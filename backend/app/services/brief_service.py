import logging
import re
from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from starlette.concurrency import run_in_threadpool

from ..database import WorkspaceDatabase
from ..schemas.ai import (
    BriefGenerationMode,
    BriefStatus,
    Briefing,
    BriefingCommitment,
    BriefingFinding,
    InteractionReference,
)
from ..schemas.commitment import CommitmentRecord
from ..schemas.deal import Deal
from ..schemas.interaction import Interaction
from ..schemas.signal import ConcernRecord, ObjectionRecord
from .llm_service import AIRateLimited, AIUnavailable, InvalidAIResponse, LLMService
from .memory_service import MemoryService
from .portfolio_service import assess_deal
from .quota_service import AIQuotaExceeded, QuotaBucket, QuotaLimits, consume_quota


logger = logging.getLogger(__name__)
MAX_BRIEF_ITEMS = 3
MAX_EXCERPT_LEN = 240
UPDATING_TIMEOUT = timedelta(seconds=120)
SENTENCE_SPLIT = re.compile(r"(?<=[.!?])\s+|\n+")


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def interaction_cursor(history: list[Interaction]) -> tuple[UUID | None, int]:
    if not history:
        return None, 0
    latest = max(history, key=lambda record: (_ensure_utc(record.timestamp), record.id))
    return latest.id, len(history)


def _upsert_brief(dialect_name: str, table, workspace_id: UUID, values: dict):
    update_cols = {
        key: val for key, val in values.items() if key not in {"deal_id", "workspace_id"}
    }
    if dialect_name == "postgresql":
        return (
            pg_insert(table)
            .values(**values)
            .on_conflict_do_update(
                index_elements=["deal_id"],
                set_=update_cols,
                where=table.c.workspace_id == workspace_id,
            )
        )
    if dialect_name == "sqlite":
        return (
            sqlite_insert(table)
            .values(**values)
            .on_conflict_do_update(
                index_elements=["deal_id"],
                set_=update_cols,
                where=table.c.workspace_id == workspace_id,
            )
        )
    raise ValueError(f"Unsupported database dialect for briefs: {dialect_name}")


def get_brief(
    database: WorkspaceDatabase,
    deal_id: UUID,
    *,
    interactions: list[Interaction] | None = None,
) -> Briefing | None:
    table = database.briefs
    with database.engine.connect() as connection:
        row = connection.execute(
            select(table).where(
                table.c.workspace_id == database.workspace_id,
                table.c.deal_id == deal_id,
            )
        ).mappings().one_or_none()
    if row is None:
        return None

    brief = Briefing.model_validate(row["content"])
    is_stale = row["status"] == "stale"
    if interactions is not None:
        latest_id, count = interaction_cursor(interactions)
        if (
            row["source_latest_interaction_id"] != latest_id
            or int(row["source_interaction_count"]) != count
        ):
            is_stale = True
    return brief.model_copy(
        update={
            "generation_mode": row["generation_mode"],
            "status": row["status"],
            "is_stale": is_stale,
            "generated_at": _ensure_utc(row["generated_at"]),
        }
    )


def save_brief(
    database: WorkspaceDatabase,
    deal_id: UUID,
    brief: Briefing,
    *,
    source_latest_interaction_id: UUID | None,
    source_interaction_count: int,
    generation_mode: BriefGenerationMode,
    status: BriefStatus = "ready",
    is_stale: bool | None = None,
) -> Briefing:
    now = datetime.now(UTC)
    generated_at = _ensure_utc(brief.generated_at)
    stale_flag = (status == "stale") if is_stale is None else is_stale
    persisted = brief.model_copy(
        update={
            "deal_id": deal_id,
            "generated_at": generated_at,
            "generation_mode": generation_mode,
            "status": status,
            "is_stale": stale_flag,
        }
    )
    values = {
        "deal_id": deal_id,
        "workspace_id": database.workspace_id,
        "content": persisted.model_dump(mode="json"),
        "source_latest_interaction_id": source_latest_interaction_id,
        "source_interaction_count": source_interaction_count,
        "generation_mode": generation_mode,
        "status": status,
        "generated_at": generated_at,
        "updated_at": now,
    }
    with database.engine.begin() as connection:
        connection.execute(
            _upsert_brief(
                database.engine.dialect.name, database.briefs, database.workspace_id, values
            )
        )
    return persisted


def mark_brief_stale(database: WorkspaceDatabase, deal_id: UUID) -> bool:
    table = database.briefs
    with database.engine.begin() as connection:
        result = connection.execute(
            update(table)
            .where(
                table.c.workspace_id == database.workspace_id,
                table.c.deal_id == deal_id,
            )
            .values(status="stale", updated_at=datetime.now(UTC))
        )
    return bool(result.rowcount)


def mark_brief_updating(database: WorkspaceDatabase, deal_id: UUID) -> bool:
    table = database.briefs
    with database.engine.begin() as connection:
        result = connection.execute(
            update(table)
            .where(
                table.c.workspace_id == database.workspace_id,
                table.c.deal_id == deal_id,
            )
            .values(status="updating", updated_at=datetime.now(UTC))
        )
    return bool(result.rowcount)


def is_brief_updating_expired(
    database: WorkspaceDatabase,
    deal_id: UUID,
    *,
    timeout: timedelta = UPDATING_TIMEOUT,
    now: datetime | None = None,
) -> bool:
    current_time = _ensure_utc(now or datetime.now(UTC))
    cutoff = current_time - timeout
    table = database.briefs
    with database.engine.connect() as connection:
        row = connection.execute(
            select(table.c.status, table.c.updated_at).where(
                table.c.workspace_id == database.workspace_id,
                table.c.deal_id == deal_id,
            )
        ).mappings().one_or_none()
    if row is None or row["status"] != "updating":
        return False
    return _ensure_utc(row["updated_at"]) <= cutoff


def reclaim_updating_brief(
    database: WorkspaceDatabase,
    deal_id: UUID,
    *,
    timeout: timedelta = UPDATING_TIMEOUT,
    now: datetime | None = None,
) -> bool:
    current_time = _ensure_utc(now or datetime.now(UTC))
    cutoff = current_time - timeout
    table = database.briefs
    with database.engine.begin() as connection:
        row = connection.execute(
            select(table.c.status, table.c.updated_at).where(
                table.c.workspace_id == database.workspace_id,
                table.c.deal_id == deal_id,
            )
        ).mappings().one_or_none()
        if row is None or row["status"] != "updating":
            return False
        if _ensure_utc(row["updated_at"]) > cutoff:
            return False
        result = connection.execute(
            update(table)
            .where(
                table.c.workspace_id == database.workspace_id,
                table.c.deal_id == deal_id,
                table.c.status == "updating",
                table.c.updated_at == row["updated_at"],
            )
            .values(status="updating", updated_at=current_time)
        )
    return bool(result.rowcount)


def _verbatim_excerpt(content: str, preferred: str | None = None) -> str:
    if not content:
        return ""
    if preferred and preferred.strip() and preferred in content:
        return preferred
    if preferred and preferred.strip():
        stripped = preferred.strip()
        if stripped in content:
            return stripped

    for segment in SENTENCE_SPLIT.split(content):
        candidate = segment.strip()
        if candidate and candidate in content:
            if len(candidate) <= MAX_EXCERPT_LEN:
                return candidate
            clipped = candidate[:MAX_EXCERPT_LEN].rsplit(" ", 1)[0].strip()
            if clipped and clipped in content:
                return clipped
            return candidate[:MAX_EXCERPT_LEN]

    trimmed = content.strip()
    if len(trimmed) <= MAX_EXCERPT_LEN:
        return trimmed
    clipped = trimmed[:MAX_EXCERPT_LEN].rsplit(" ", 1)[0].strip()
    return clipped if clipped and clipped in content else trimmed[:MAX_EXCERPT_LEN]


def _topics_from_text(text: str) -> set[str]:
    lowered = text.casefold()
    topics = set()
    if any(term in lowered for term in ("security", "soc 2", "soc2", "compliance", "residency", "privacy", "pen-test", "dpa")):
        topics.add("security")
    if any(term in lowered for term in ("budget", "freeze", "frozen", "postpone", "delay", "defer")):
        topics.add("budget")
    if any(term in lowered for term in ("pricing", "price", "procurement", "contract", "legal", "commercial", "term")):
        topics.add("commercial")
    return topics


def _briefing_commitments(commitments: list[CommitmentRecord]) -> list[BriefingCommitment]:
    return [
        BriefingCommitment(
            id=c.id,
            direction=c.direction,
            status=c.status,
            label=c.label,
            quote=c.quote,
            due_date=c.due_date.isoformat() if c.due_date else None,
            source_interaction_id=c.source_interaction_id,
        )
        for c in commitments
        if c.status == "open"
    ]


def build_deterministic_brief(
    deal: Deal,
    history: list[Interaction],
    concerns: list[ConcernRecord],
    objections: list[ObjectionRecord],
    *,
    commitments: list[CommitmentRecord] | None = None,
    risk_level: str | None = None,
    status: BriefStatus = "ready",
) -> Briefing:
    sorted_history = sorted(history, key=lambda record: (_ensure_utc(record.timestamp), record.id))
    by_id = {record.id: record for record in sorted_history}
    resolved_risk = risk_level
    if resolved_risk is None:
        resolved_risk = assess_deal(
            deal, sorted_history, datetime.now(UTC), concerns=concerns, objections=objections
        ).risk_level.lower()

    if not sorted_history:
        return Briefing(
            deal_id=deal.id,
            generated_at=datetime.now(UTC),
            risk_level=resolved_risk,
            customer_overview=f"{deal.company_name} is in the {deal.stage} stage. No interactions are recorded.",
            generation_mode="deterministic",
            status=status,
            is_stale=False,
        )

    references_by_interaction: dict[UUID, InteractionReference] = {}

    def record_ref(record: Interaction, preferred_quote: str | None = None) -> str | None:
        quote = _verbatim_excerpt(record.content, preferred_quote)
        if not quote or quote not in record.content:
            return None
        references_by_interaction.setdefault(
            record.id,
            InteractionReference(
                interaction_id=record.id,
                quote=quote,
                date=_ensure_utc(record.timestamp),
                type=record.interaction_type,
            ),
        )
        return quote

    open_objections = sorted(
        (o for o in objections if o.status == "open"),
        key=lambda o: (o.severity != "high", _ensure_utc(o.created_at)),
    )
    unresolved_objections: list[BriefingFinding] = []
    for objection in open_objections[:MAX_BRIEF_ITEMS]:
        source = by_id.get(objection.source_interaction_id)
        if source is None:
            continue
        quote = record_ref(source, objection.quote)
        if quote:
            unresolved_objections.append(
                BriefingFinding(
                    label=quote,
                    source_interaction_ids=[str(source.id)],
                )
            )

    # Prefer open concerns first; omit dismissed ones.
    visible_concerns = sorted(
        (c for c in concerns if c.status != "dismissed"),
        key=lambda c: (c.status != "open", c.severity != "high", _ensure_utc(c.created_at)),
    )
    previous_concerns: list[BriefingFinding] = []
    for concern in visible_concerns[:MAX_BRIEF_ITEMS]:
        source = by_id.get(concern.source_interaction_id)
        if source is None:
            continue
        quote = record_ref(source, concern.quote)
        if quote:
            previous_concerns.append(
                BriefingFinding(
                    label=quote,
                    source_interaction_ids=[str(source.id)],
                )
            )

    recent_developments: list[str] = []
    for record in reversed(sorted_history[-MAX_BRIEF_ITEMS:]):
        quote = record_ref(record)
        if quote:
            recent_developments.append(quote)

    latest = sorted_history[-1]
    latest_quote = _verbatim_excerpt(latest.content)
    plural = "" if len(sorted_history) == 1 else "s"
    overview = (
        f"{deal.company_name} is in the {deal.stage} stage with "
        f"{len(sorted_history)} recorded interaction{plural}."
    )
    if latest_quote:
        overview = f"{overview} “{latest_quote}”"

    topic_sources = [item.label for item in previous_concerns + unresolved_objections] + recent_developments
    topics: set[str] = set()
    for text in topic_sources:
        topics.update(_topics_from_text(text))

    suggested_questions: list[str] = []
    recommendations: list[str] = []
    if "security" in topics:
        suggested_questions.append("What evidence does the security or compliance team still need?")
        recommendations.append("Share the requested security documentation before the next call.")
    if "budget" in topics:
        suggested_questions.append("What timeline or smaller scope fits the current budget?")
        recommendations.append("Confirm a concrete revisit date and check whether a limited pilot is viable.")
    if "commercial" in topics:
        suggested_questions.append("Which legal or commercial terms remain open before approval?")
        recommendations.append("Align on open contract terms and confirm the decision owner.")
    if not suggested_questions:
        suggested_questions.append("What is the single next step required to move this deal forward?")
    if not recommendations:
        recommendations.append("Confirm next steps and decision timing after the meeting.")

    references = sorted(
        references_by_interaction.values(),
        key=lambda ref: (_ensure_utc(ref.date), ref.interaction_id),
    )

    return Briefing(
        deal_id=deal.id,
        generated_at=datetime.now(UTC),
        risk_level=resolved_risk,
        customer_overview=overview,
        previous_concerns=previous_concerns,
        unresolved_objections=unresolved_objections,
        commitments=_briefing_commitments(commitments or []),
        recent_developments=recent_developments,
        suggested_questions=suggested_questions[:MAX_BRIEF_ITEMS],
        recommendations=recommendations[:MAX_BRIEF_ITEMS],
        supporting_interaction_ids=[ref.interaction_id for ref in references],
        references=references,
        generation_mode="deterministic",
        status=status,
        is_stale=False,
    )


async def generate_and_save_brief(
    database: WorkspaceDatabase,
    deal_id: UUID,
    user_id: UUID | None,
    llm: LLMService,
    memory: MemoryService | None,
    quota_limits: QuotaLimits,
    *,
    bucket: QuotaBucket = "auto_brief",
) -> Briefing | None:
    deal = await run_in_threadpool(database.get_deal, deal_id)
    if deal is None:
        return None

    history = await run_in_threadpool(database.list_interactions, deal_id)
    concerns = await run_in_threadpool(database.list_concerns, deal_id)
    objections = await run_in_threadpool(database.list_objections, deal_id)
    commitments = await run_in_threadpool(database.list_commitments, deal_id)
    workspace_timezone = await run_in_threadpool(database.get_workspace_timezone)
    latest_id, count = interaction_cursor(history)
    detail = assess_deal(
        deal, history, datetime.now(UTC),
        concerns=concerns, objections=objections, commitments=commitments,
        workspace_timezone=workspace_timezone,
    )
    risk_level = detail.risk_level.lower()

    # Preserve existing readable content while marking the row as updating.
    await run_in_threadpool(mark_brief_updating, database, deal_id)

    def persist_deterministic() -> Briefing:
        fallback = build_deterministic_brief(
            deal, history, concerns, objections, commitments=commitments, risk_level=risk_level, status="ready"
        )
        return save_brief(
            database,
            deal_id,
            fallback,
            source_latest_interaction_id=latest_id,
            source_interaction_count=count,
            generation_mode="deterministic",
            status="ready",
        )

    if not history or not llm.is_configured:
        return await run_in_threadpool(persist_deterministic)

    if user_id is not None:
        try:
            await run_in_threadpool(
                consume_quota, database, user_id, bucket, quota_limits.for_bucket(bucket)
            )
        except AIQuotaExceeded:
            logger.info("AI quota exhausted for %s; saving deterministic brief", bucket)
            return await run_in_threadpool(persist_deterministic)

    try:
        if memory is not None:
            context_history = await memory.context(
                database,
                deal.id,
                history,
                "Customer concerns, unresolved objections, purchase delays, and recent developments",
            )
        else:
            context_history = history
        generated = await run_in_threadpool(llm.briefing, deal, context_history, risk_level)
    except (AIUnavailable, AIRateLimited, InvalidAIResponse) as error:
        logger.warning("Falling back to deterministic brief (%s)", type(error).__name__)
        return await run_in_threadpool(persist_deterministic)

    return await run_in_threadpool(
        save_brief,
        database,
        deal_id,
        generated.model_copy(update={"commitments": _briefing_commitments(commitments)}),
        source_latest_interaction_id=latest_id,
        source_interaction_count=count,
        generation_mode="ai",
        status="ready",
    )
