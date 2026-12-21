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
POSTPONEMENT = re.compile(r"\b(postponed|deferred|rescheduled|delayed)\b", re.I)
NEGATIVE = re.compile(r"\b(negative feedback|unhappy|dissatisfied|disappointed)\b", re.I)
NEGATION = re.compile(r"\b(?:no|never|(?:was|were|did|is|are) not)\b", re.I)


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
    skipped_existing: int = 0

    def add(self, other: "BackfillSummary") -> None:
        self.processed_interactions += other.processed_interactions
        self.concerns_created += other.concerns_created
        self.objections_created += other.objections_created
        self.signals_resolved += other.signals_resolved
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

    for raw_sentence in re.split(r"[.!?;\n]+", text):
        quote = raw_sentence.strip()
        if not quote:
            continue
        objection = OBJECTION.search(quote)
        resolution = RESOLUTION.search(quote)
        negative = NEGATION.search(quote)
        if resolution and not negative and not objection:
            topic = (resolution["subject"] or resolution["object"]).casefold()
            concerns.pop(topic, None)
            objections.pop(topic, None)
            resolved_topics[topic] = None
            continue

        topics = list(TOPIC.finditer(quote))
        start, end = objection.span() if objection else (0, 0)
        closest = min(
            topics,
            key=lambda match: max(start - match.end(), match.start() - end, 0),
            default=None,
        )
        topic = _topic_key(quote, closest)
        if CONCERN.search(quote) and not negative:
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
        if not negative and (objection or (closest and "still pending" in quote.casefold())):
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

    for table, candidates, created_attr in (
        (database.concerns, extracted.concerns, "concerns_created"),
        (database.objections, extracted.objections, "objections_created"),
    ):
        if not candidates:
            continue
        fingerprints = [candidate.fingerprint for candidate in candidates]
        existing = set(
            connection.scalars(
                select(table.c.fingerprint).where(
                    table.c.workspace_id == workspace_id,
                    table.c.deal_id == deal_id,
                    table.c.fingerprint.in_(fingerprints),
                )
            ).all()
        )
        for candidate in candidates:
            if candidate.fingerprint in existing:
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
                existing.add(candidate.fingerprint)
            except IntegrityError:
                # Another writer inserted the same fingerprint concurrently; never overwrite it.
                summary.skipped_existing += 1

    if extracted.resolved_topics:
        interactions_table = database.interactions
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
            interaction_ts = interaction.timestamp.astimezone(UTC)
            to_resolve = [
                row_id
                for row_id, source_ts in open_rows
                if (source_ts.replace(tzinfo=UTC) if source_ts.tzinfo is None else source_ts.astimezone(UTC))
                <= interaction_ts
            ]
            if to_resolve:
                result = connection.execute(
                    update(table)
                    .where(
                        table.c.workspace_id == workspace_id,
                        table.c.id.in_(to_resolve),
                        table.c.status == "open",
                    )
                    .values(status="resolved", updated_at=now)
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
