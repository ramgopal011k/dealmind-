import hashlib
import re
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal
from uuid import UUID, uuid4

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError

from ..database import Database, WorkspaceDatabase
from ..schemas.interaction import Interaction
from ..schemas.signal import SignalStatus


CONCERN = re.compile(r"\b(concerns?|security review|compliance review|data residency)\b", re.I)
TOPIC_PATTERN = r"security review|compliance review|data residency|vendor approval|security|privacy|budget|pricing|legal|contract|procurement"
TOPIC = re.compile(rf"\b(?:{TOPIC_PATTERN})\b", re.I)
OBJECTION = re.compile(
    r"\b(?:unresolved (?:objections?|concerns?|requirements?)|has not approved|will not proceed|"
    r"(?:approval|review|deal|purchase|contract|procurement) (?:(?:is|was|remains) )?blocked|"
    rf"blocked (?:by|on) (?:the )?(?:{TOPIC_PATTERN}))\b",
    re.I,
)
RESOLUTION = re.compile(
    rf"\b(?:(?P<subject>{TOPIC_PATTERN})(?: (?:objection|concern|requirements?))?"
    r" (?:(?:was|is|has been|were|are) )?(?:resolved|approved|cleared)|"
    rf"(?<!not )(?<!not yet )(?:resolved|approved|cleared) (?:the )?(?P<object>{TOPIC_PATTERN}))\b",
    re.I,
)
CLAUSE_SPLIT = re.compile(
    r"[.!?;\n]+|(?:,\s*)?\b(?:but|however|although|though|(?<!not\s)yet|while|whereas)\b\s*,?\s*",
    re.I,
)
POSTPONEMENT = re.compile(r"\b(postponed|deferred|rescheduled|delayed)\b", re.I)
NEGATIVE = re.compile(r"\b(negative feedback|unhappy|dissatisfied|disappointed)\b", re.I)
NEGATION = re.compile(
    r"\b(?:no|not|never|none|nothing|neither|nor|without|cannot|"
    r"(?:isn|aren|wasn|weren|hasn|haven|hadn|ain|don|doesn|didn|won|can|couldn|wouldn|shouldn)['’]t)\b",
    re.I,
)


def _as_utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


@dataclass(frozen=True)
class SignalCandidate:
    kind: Literal["concern", "objection"]
    label: str
    detail: str
    category: str
    severity: Literal["medium", "high"]
    quote: str
    source_interaction_id: UUID
    fingerprint: str


@dataclass(frozen=True)
class ExtractedSignals:
    concerns: list[SignalCandidate]
    objections: list[SignalCandidate]
    resolved_topics: list[str]


@dataclass
class BackfillSummary:
    processed_interactions: int = 0
    concerns_created: int = 0
    objections_created: int = 0
    signals_resolved: int = 0
    signals_reopened: int = 0
    skipped_existing: int = 0

    def add(self, other: "BackfillSummary") -> None:
        self.processed_interactions += other.processed_interactions
        self.concerns_created += other.concerns_created
        self.objections_created += other.objections_created
        self.signals_resolved += other.signals_resolved
        self.signals_reopened += other.signals_reopened
        self.skipped_existing += other.skipped_existing


def signal_fingerprint(kind: Literal["concern", "objection"], topic_key: str) -> str:
    return hashlib.sha256(f"{kind}:{topic_key}".encode("utf-8")).hexdigest()


def _topic_key(sentence: str, closest_match: re.Match[str] | None) -> str:
    if closest_match is not None:
        return closest_match.group().casefold()
    normalized = " ".join(sentence.casefold().split())
    quote_hash = hashlib.sha256(normalized.encode("utf-8")).hexdigest()[:16]
    return f"quote-{quote_hash}"


def extract_interaction_signals(interaction: Interaction) -> ExtractedSignals:
    text = interaction.content
    concerns: dict[str, SignalCandidate] = {}
    objections: dict[str, SignalCandidate] = {}
    resolved_topics: dict[str, None] = {}

    for raw_sentence in CLAUSE_SPLIT.split(text):
        quote = raw_sentence.strip()
        if not quote:
            continue
        objection = OBJECTION.search(quote)
        resolution = RESOLUTION.search(quote)
        postponement = POSTPONEMENT.search(quote)
        negative = NEGATION.search(quote)
        if resolution and not negative and not objection:
            topic = (resolution["subject"] or resolution["object"]).casefold()
            concerns.pop(topic, None)
            objections.pop(topic, None)
            resolved_topics[topic] = None
            continue

        topics = list(TOPIC.finditer(quote))
        anchor = objection or postponement
        start, end = anchor.span() if anchor else (0, 0)
        closest = min(
            topics,
            key=lambda match: max(start - match.end(), match.start() - end, 0),
            default=None,
        )
        topic = _topic_key(quote, closest)
        if (CONCERN.search(quote) or postponement) and not negative:
            concerns[topic] = SignalCandidate(
                kind="concern",
                label="Concern mentioned",
                detail=text,
                category="general",
                severity="medium",
                quote=quote,
                source_interaction_id=interaction.id,
                fingerprint=signal_fingerprint("concern", topic),
            )
        if objection or (not negative and closest and "still pending" in quote.casefold()):
            objections[topic] = SignalCandidate(
                kind="objection",
                label="Possible unresolved objection",
                detail=text,
                category="general",
                severity="high",
                quote=quote,
                source_interaction_id=interaction.id,
                fingerprint=signal_fingerprint("objection", topic),
            )

    return ExtractedSignals(
        concerns=list(concerns.values()),
        objections=list(objections.values()),
        resolved_topics=list(resolved_topics.keys()),
    )


def _apply_extracted(
    connection,
    database: WorkspaceDatabase,
    interaction: Interaction,
    extracted: ExtractedSignals,
    now: datetime,
) -> BackfillSummary:
    summary = BackfillSummary(processed_interactions=1)
    workspace_id = database.workspace_id
    deal_id = interaction.deal_id
    interactions_table = database.interactions
    interaction_ts = _as_utc(interaction.timestamp)

    for table, candidates, created_attr in (
        (database.concerns, extracted.concerns, "concerns_created"),
        (database.objections, extracted.objections, "objections_created"),
    ):
        if not candidates:
            continue
        fingerprints = [candidate.fingerprint for candidate in candidates]
        existing_rows = connection.execute(
            select(
                table.c.id,
                table.c.fingerprint,
                table.c.status,
                table.c.updated_at,
                interactions_table.c.timestamp.label("source_ts"),
            )
            .outerjoin(
                interactions_table,
                (table.c.source_interaction_id == interactions_table.c.id)
                & (table.c.workspace_id == interactions_table.c.workspace_id)
                & (table.c.deal_id == interactions_table.c.deal_id),
            )
            .where(
                table.c.workspace_id == workspace_id,
                table.c.deal_id == deal_id,
                table.c.fingerprint.in_(fingerprints),
            )
        ).all()
        existing_by_fp = {row.fingerprint: row for row in existing_rows}
        for candidate in candidates:
            existing_row = existing_by_fp.get(candidate.fingerprint)
            if existing_row is not None:
                if (
                    existing_row.status == "resolved"
                    and existing_row.updated_at is not None
                    and interaction_ts > _as_utc(existing_row.updated_at)
                ):
                    result = connection.execute(
                        update(table)
                        .where(
                            table.c.workspace_id == workspace_id,
                            table.c.id == existing_row.id,
                            table.c.status == "resolved",
                        )
                        .values(
                            status="open",
                            source_interaction_id=candidate.source_interaction_id,
                            quote=candidate.quote,
                            detail=candidate.detail,
                            updated_at=now,
                        )
                    )
                    if result.rowcount:
                        summary.signals_reopened += result.rowcount
                    else:
                        summary.skipped_existing += 1
                else:
                    summary.skipped_existing += 1
                continue
            values = {
                "id": uuid4(),
                "workspace_id": workspace_id,
                "deal_id": deal_id,
                "label": candidate.label,
                "detail": candidate.detail,
                "severity": candidate.severity,
                "status": "open",
                "quote": candidate.quote,
                "source_interaction_id": candidate.source_interaction_id,
                "owner_id": None,
                "due_date": None,
                "fingerprint": candidate.fingerprint,
                "created_at": now,
                "updated_at": now,
            }
            if candidate.kind == "concern":
                values["category"] = candidate.category
            try:
                with connection.begin_nested():
                    connection.execute(table.insert().values(**values))
                setattr(summary, created_attr, getattr(summary, created_attr) + 1)
                existing_by_fp[candidate.fingerprint] = None
            except IntegrityError:
                # Another writer inserted the same fingerprint concurrently; never overwrite it.
                summary.skipped_existing += 1

    if extracted.resolved_topics:
        for kind, table in (("concern", database.concerns), ("objection", database.objections)):
            fps = [signal_fingerprint(kind, topic) for topic in extracted.resolved_topics]
            open_rows = connection.execute(
                select(table.c.id, interactions_table.c.timestamp)
                .join(
                    interactions_table,
                    (table.c.source_interaction_id == interactions_table.c.id)
                    & (table.c.workspace_id == interactions_table.c.workspace_id)
                    & (table.c.deal_id == interactions_table.c.deal_id),
                )
                .where(
                    table.c.workspace_id == workspace_id,
                    table.c.deal_id == deal_id,
                    table.c.fingerprint.in_(fps),
                    table.c.status == "open",
                )
            ).all()
            to_resolve = [
                row_id
                for row_id, source_ts in open_rows
                if _as_utc(source_ts) <= interaction_ts
            ]
            if to_resolve:
                result = connection.execute(
                    update(table)
                    .where(
                        table.c.workspace_id == workspace_id,
                        table.c.id.in_(to_resolve),
                        table.c.status == "open",
                    )
                    .values(status="resolved", updated_at=interaction_ts)
                )
                summary.signals_resolved += result.rowcount or 0

    return summary


def persist_interaction_signals(
    database: WorkspaceDatabase, interaction: Interaction
) -> BackfillSummary:
    extracted = extract_interaction_signals(interaction)
    if not extracted.concerns and not extracted.objections and not extracted.resolved_topics:
        return BackfillSummary(processed_interactions=1)
    now = datetime.now(UTC)
    with database.engine.begin() as connection:
        return _apply_extracted(connection, database, interaction, extracted, now)


def backfill_workspace_signals(database: WorkspaceDatabase) -> BackfillSummary:
    total = BackfillSummary()
    history = sorted(
        database.list_portfolio_interactions(),
        key=lambda record: (record.timestamp, record.id),
    )
    now = datetime.now(UTC)
    with database.engine.begin() as connection:
        for interaction in history:
            extracted = extract_interaction_signals(interaction)
            if not extracted.concerns and not extracted.objections and not extracted.resolved_topics:
                total.processed_interactions += 1
                continue
            total.add(_apply_extracted(connection, database, interaction, extracted, now))
    return total


def backfill_all_workspaces(
    database: Database, workspace_id: UUID | None = None
) -> BackfillSummary:
    total = BackfillSummary()
    workspace_ids = [workspace_id] if workspace_id is not None else database.list_all_workspace_ids()
    for ws_id in workspace_ids:
        total.add(backfill_workspace_signals(WorkspaceDatabase(database, ws_id)))
    return total
