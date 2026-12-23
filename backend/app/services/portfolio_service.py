from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from ..database import DealInteractionStats, WorkspaceDatabase
from ..schemas.commitment import CommitmentRecord
from ..schemas.contact import DealContact
from ..schemas.deal import Deal
from ..schemas.interaction import Interaction
from ..schemas.portfolio import (
    Dashboard, DashboardMetrics, DealDetail, DealPriority, DealSummary, Intelligence, MemoryCounts,
    PipelineStage, PortfolioSignal, Signal,
)
from ..schemas.signal import ConcernRecord, ObjectionRecord
from .contact_service import attribute_quote_speaker, find_unrecognized_speakers
from .signal_service import NEGATION, NEGATIVE, POSTPONEMENT


CLOSED_STAGES = {"closed won", "closed lost"}


def _local_today(now: datetime, workspace_timezone: str = "UTC") -> date:
    utc_now = now.replace(tzinfo=UTC) if now.tzinfo is None else now.astimezone(UTC)
    try:
        tz = ZoneInfo(workspace_timezone or "UTC")
    except ZoneInfoNotFoundError:
        tz = ZoneInfo("UTC")
    return utc_now.astimezone(tz).date()


def _commitment_metrics(
    commitments: list[CommitmentRecord], local_today: date
) -> dict[str, int | str | None]:
    open_items = [c for c in commitments if c.status == "open"]
    overdue_ours = [
        c for c in open_items if c.direction == "ours" and c.due_date is not None and c.due_date < local_today
    ]
    overdue_theirs = [
        c for c in open_items if c.direction == "theirs" and c.due_date is not None and c.due_date < local_today
    ]
    return {
        "open_commitments": len(open_items),
        "overdue_ours_commitments": len(overdue_ours),
        "overdue_theirs_commitments": len(overdue_theirs),
        "next_overdue_ours_label": overdue_ours[0].label if overdue_ours else None,
        "next_overdue_theirs_label": overdue_theirs[0].label if overdue_theirs else None,
    }


def _signal_from_record(record: ConcernRecord | ObjectionRecord) -> Signal:
    source_id = str(record.source_interaction_id)
    return Signal(
        id=str(record.id),
        label=record.label,
        detail=record.detail,
        category=record.category if isinstance(record, ConcernRecord) else "general",
        severity=record.severity,
        status=record.status,
        quote=record.quote,
        source_interaction_id=source_id,
        owner_id=record.owner_id,
        owner_name=record.owner_name,
        due_date=record.due_date,
        raised_at=record.created_at,
        updated_at=record.updated_at,
        source_interaction_ids=[source_id],
    )


def _interaction_risks(history: list[Interaction], now: datetime) -> list[Signal]:
    risks: list[Signal] = []
    postponed: list[Interaction] = []
    for record in sorted(history, key=lambda item: (item.timestamp, item.id)):
        text = record.content
        if NEGATIVE.search(text) and not NEGATION.search(text):
            risks.append(Signal(
                id=f"feedback-{record.id}", label="Negative feedback mentioned", category="feedback",
                severity="medium", detail=text, raised_at=record.timestamp,
                source_interaction_ids=[str(record.id)],
            ))
        if (
            record.timestamp >= now - timedelta(days=30)
            and POSTPONEMENT.search(text)
            and not NEGATION.search(text)
        ):
            postponed.append(record)
    if len(postponed) >= 2:
        risks.append(Signal(
            id="repeated-postponements", label="Repeated postponement mentions",
            detail="Two or more interactions in the last 30 days mention a delay.",
            category="timing", severity="high", raised_at=postponed[-1].timestamp,
            source_interaction_ids=[str(record.id) for record in postponed],
        ))
    return risks


def is_closed(deal: Deal) -> bool:
    return deal.stage.lower() in CLOSED_STAGES or deal.status.lower() in {"won", "lost"}


def _evaluate_risks(
    deal: Deal,
    last_activity: datetime,
    last_interaction_id: UUID | None,
    open_objections: list[Signal],
    extra_risks: list[Signal],
    now: datetime,
) -> tuple[list[Signal], Literal["Low", "Medium", "High"]]:
    closed = is_closed(deal)
    risks = list(extra_risks)
    if not closed and deal.status in {"At Risk", "Stalled"}:
        risks.append(Signal(
            id="recorded-status", label=f"Marked {deal.status}",
            detail="This status was set on the deal.", category="status",
            severity="high" if deal.status == "At Risk" else "medium",
            raised_at=deal.created_at, source_interaction_ids=[],
        ))
    if not closed and last_activity < now - timedelta(days=14):
        risks.append(Signal(
            id="follow-up-gap", label="Follow-up gap",
            detail="No interaction has been logged for more than 14 days.",
            category="activity", severity="medium", raised_at=last_activity,
            source_interaction_ids=[str(last_interaction_id)] if last_interaction_id else [],
        ))
    risks.extend(open_objections)
    level: Literal["Low", "Medium", "High"] = "Low"
    if not closed:
        if any(signal.severity == "high" for signal in risks):
            level = "High"
        elif risks:
            level = "Medium"
    return risks, level


def _summarize_deal(
    deal: Deal,
    stats: DealInteractionStats | None,
    open_concerns_count: int,
    open_objections: list[Signal],
    extra_risks: list[Signal],
    last_interaction_id: UUID | None,
    now: datetime,
    *,
    commitments: list[CommitmentRecord] | None = None,
    local_today: date | None = None,
) -> tuple[DealSummary, list[Signal]]:
    last_interaction_at = stats.last_interaction_at if stats is not None else None
    interaction_count = stats.interaction_count if stats is not None else 0
    last_activity = last_interaction_at or deal.created_at
    risks, level = _evaluate_risks(
        deal, last_activity, last_interaction_id, open_objections, extra_risks, now
    )
    fields = deal.model_dump()
    if level == "High":
        fields["status"] = "At Risk"
    c_metrics = _commitment_metrics(commitments or [], local_today or _local_today(now))
    summary = DealSummary(
        **fields,
        recorded_status=deal.status,
        last_interaction_at=last_interaction_at,
        interaction_count=interaction_count,
        open_concerns=open_concerns_count,
        open_objections=len(open_objections),
        risk_level=level,
        **c_metrics,
    )
    return summary, risks


def _attribute_signals(
    signals: list[Signal],
    interactions_by_id: dict[str, Interaction],
    contacts: list[DealContact],
) -> list[Signal]:
    if not contacts:
        return signals
    attributed: list[Signal] = []
    for signal in signals:
        source_id = signal.source_interaction_id or (
            signal.source_interaction_ids[0] if signal.source_interaction_ids else None
        )
        interaction = interactions_by_id.get(source_id) if source_id else None
        speaker = (
            attribute_quote_speaker(interaction.content, signal.quote, contacts)
            if interaction is not None and signal.quote
            else None
        )
        if speaker is not None:
            attributed.append(
                signal.model_copy(
                    update={"contact_id": speaker.contact_id, "contact_name": speaker.contact_name}
                )
            )
        else:
            attributed.append(signal)
    return attributed


def assess_deal(
    deal: Deal,
    history: list[Interaction],
    now: datetime,
    *,
    concerns: list[ConcernRecord],
    objections: list[ObjectionRecord],
    commitments: list[CommitmentRecord] | None = None,
    contacts: list[DealContact] | None = None,
    workspace_timezone: str = "UTC",
) -> DealDetail:
    history = sorted(history, key=lambda record: (record.timestamp, record.id))
    last = history[-1] if history else None
    stats = (
        DealInteractionStats(interaction_count=len(history), last_interaction_at=last.timestamp)
        if last is not None
        else None
    )
    linked_contacts = list(contacts or [])
    commitment_list = list(commitments or [])
    interactions_by_id = {str(record.id): record for record in history}
    concern_signals = _attribute_signals(
        [_signal_from_record(record) for record in concerns], interactions_by_id, linked_contacts
    )
    objection_signals = _attribute_signals(
        [_signal_from_record(record) for record in objections], interactions_by_id, linked_contacts
    )
    open_concerns = [item for item in concern_signals if item.status == "open"]
    open_objections = [item for item in objection_signals if item.status == "open"]
    extra_risks = _interaction_risks(history, now)
    summary, risks = _summarize_deal(
        deal,
        stats,
        len(open_concerns),
        open_objections,
        extra_risks,
        last.id if last is not None else None,
        now,
        commitments=commitment_list,
        local_today=_local_today(now, workspace_timezone),
    )
    return DealDetail(
        **summary.model_dump(),
        interactions=history,
        concerns=concern_signals,
        objections=objection_signals,
        commitments=commitment_list,
        risks=risks,
        contacts=linked_contacts,
        unrecognized_speakers=find_unrecognized_speakers(history, linked_contacts),
    )


def get_deal_detail(
    database: WorkspaceDatabase, deal: Deal, now: datetime | None = None
) -> DealDetail:
    return assess_deal(
        deal,
        database.list_interactions(deal.id),
        now or datetime.now(UTC),
        concerns=database.list_concerns(deal.id),
        objections=database.list_objections(deal.id),
        commitments=database.list_commitments(deal.id),
        contacts=database.list_deal_contacts(deal.id),
        workspace_timezone=database.get_workspace_timezone(),
    )


def _group_signals_by_deal(
    concerns: list[ConcernRecord], objections: list[ObjectionRecord]
) -> tuple[dict[UUID, list[Signal]], dict[UUID, list[Signal]]]:
    concerns_by_deal: dict[UUID, list[Signal]] = defaultdict(list)
    objections_by_deal: dict[UUID, list[Signal]] = defaultdict(list)
    for record in concerns:
        concerns_by_deal[record.deal_id].append(_signal_from_record(record))
    for record in objections:
        objections_by_deal[record.deal_id].append(_signal_from_record(record))
    return concerns_by_deal, objections_by_deal


def _group_commitments_by_deal(
    commitments: list[CommitmentRecord],
) -> dict[UUID, list[CommitmentRecord]]:
    grouped: dict[UUID, list[CommitmentRecord]] = defaultdict(list)
    for record in commitments:
        grouped[record.deal_id].append(record)
    return grouped


def list_deal_summaries(
    database: WorkspaceDatabase, search: str = "", now: datetime | None = None
) -> list[DealSummary]:
    current = now or datetime.now(UTC)
    deals = database.list_deals(search=search)
    if not deals:
        return []
    local_today = _local_today(current, database.get_workspace_timezone())
    stats_by_deal = database.interaction_stats_by_deal()
    concerns_by_deal, objections_by_deal = _group_signals_by_deal(
        database.list_concerns(status="open"),
        database.list_objections(status="open"),
    )
    commitments_by_deal = _group_commitments_by_deal(database.list_commitments(status="open"))
    return [
        _summarize_deal(
            deal,
            stats_by_deal.get(deal.id),
            len(concerns_by_deal[deal.id]),
            objections_by_deal[deal.id],
            [],
            None,
            current,
            commitments=commitments_by_deal[deal.id],
            local_today=local_today,
        )[0]
        for deal in deals
    ]


DASHBOARD_EXCERPT_CHARS = 280


def _excerpt_interaction(record: Interaction, max_chars: int = DASHBOARD_EXCERPT_CHARS) -> Interaction:
    if len(record.content) <= max_chars:
        return record
    clipped = record.content[:max_chars].rstrip()
    last_space = clipped.rfind(" ")
    if last_space > max_chars // 2:
        clipped = clipped[:last_space].rstrip()
    return record.model_copy(update={"content": f"{clipped}…"})


def build_dashboard(database: WorkspaceDatabase) -> Dashboard:
    now = datetime.now(UTC)
    local_today = _local_today(now, database.get_workspace_timezone())
    raw_deals = database.list_deals()
    stats_by_deal = database.interaction_stats_by_deal()
    recent_activity = database.count_recent_interactions(now - timedelta(days=7))
    recent = database.recent_interactions(limit=6)
    concerns_by_deal, objections_by_deal = _group_signals_by_deal(
        database.list_concerns(status="open"),
        database.list_objections(status="open"),
    )
    commitments_by_deal = _group_commitments_by_deal(database.list_commitments(status="open"))
    recent_by_deal: dict[UUID, list[Interaction]] = defaultdict(list)
    for item in recent:
        recent_by_deal[item.deal_id].append(item)

    summaries: list[DealSummary] = []
    risks_by_deal: dict[UUID, list[Signal]] = {}
    for deal in raw_deals:
        deal_recent = sorted(
            recent_by_deal.get(deal.id, []),
            key=lambda item: (item.timestamp, item.id),
        )
        summary, risks = _summarize_deal(
            deal,
            stats_by_deal.get(deal.id),
            len(concerns_by_deal[deal.id]),
            objections_by_deal[deal.id],
            _interaction_risks(deal_recent, now),
            deal_recent[-1].id if deal_recent else None,
            now,
            commitments=commitments_by_deal[deal.id],
            local_today=local_today,
        )
        summaries.append(summary)
        risks_by_deal[deal.id] = risks

    summaries.sort(key=lambda deal: (deal.last_interaction_at or deal.created_at, deal.id), reverse=True)
    active = [deal for deal in summaries if not is_closed(deal)]
    at_risk = [deal for deal in active if deal.risk_level == "High"]
    priorities = sorted(
        (
            deal
            for deal in active
            if deal.risk_level in {"High", "Medium"}
            or deal.overdue_ours_commitments > 0
            or deal.overdue_theirs_commitments > 0
        ),
        key=lambda deal: (
            deal.open_objections > 0 or deal.overdue_ours_commitments > 0,
            deal.overdue_theirs_commitments > 0,
            deal.risk_level == "High",
            deal.open_objections,
            deal.deal_value,
            deal.id,
        ),
        reverse=True,
    )
    stage_totals: dict[str, list[Decimal]] = defaultdict(list)
    for deal in summaries:
        stage_totals[deal.stage].append(deal.deal_value)

    return Dashboard(
        metrics=DashboardMetrics(
            total_deals=len(summaries),
            pipeline_value=sum((deal.deal_value for deal in active), Decimal(0)),
            at_risk_deals=len(at_risk),
            recent_activity=recent_activity,
            won_value=sum(
                (deal.deal_value for deal in summaries if deal.stage.lower() == "closed won"),
                Decimal(0),
            ),
            value_at_risk=sum((deal.deal_value for deal in at_risk), Decimal(0)),
        ),
        deals=summaries,
        interactions=[_excerpt_interaction(item) for item in recent],
        pipeline=[
            PipelineStage(stage=stage, count=len(values), value=sum(values, Decimal(0)))
            for stage, values in stage_totals.items()
        ],
        priority_deals=[
            DealPriority(deal=deal, reasons=risks_by_deal[deal.id]) for deal in priorities[:8]
        ],
    )


def build_intelligence(database: WorkspaceDatabase) -> Intelligence:
    now = datetime.now(UTC)
    raw_deals = database.list_deals()
    stats_by_deal = database.interaction_stats_by_deal()
    open_concerns = database.list_concerns(status="open")
    open_objections = database.list_objections(status="open")
    concerns_by_deal, objections_by_deal = _group_signals_by_deal(open_concerns, open_objections)
    recent = database.recent_interactions(limit=50)
    sync_counts = database.memory_status_counts()

    deals = [
        _summarize_deal(
            deal,
            stats_by_deal.get(deal.id),
            len(concerns_by_deal[deal.id]),
            objections_by_deal[deal.id],
            [],
            None,
            now,
        )[0]
        for deal in raw_deals
    ]
    deal_ids = {deal.id for deal in deals}
    return Intelligence(
        deals=deals,
        concerns=[
            PortfolioSignal(**_signal_from_record(record).model_dump(), deal_id=record.deal_id)
            for record in open_concerns
            if record.deal_id in deal_ids
        ],
        objections=[
            PortfolioSignal(**_signal_from_record(record).model_dump(), deal_id=record.deal_id)
            for record in open_objections
            if record.deal_id in deal_ids
        ],
        interactions=[_excerpt_interaction(item) for item in recent],
        memory_sync=MemoryCounts(
            total=sum(sync_counts.values()),
            synced=sync_counts.get("synced", 0),
            pending=sync_counts.get("pending", 0),
            failed=sync_counts.get("failed", 0),
            not_configured=sync_counts.get("not_configured", 0),
        ),
    )
