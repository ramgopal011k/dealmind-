import re
from collections import Counter, defaultdict
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from ..database import WorkspaceDatabase
from ..schemas.deal import Deal
from ..schemas.interaction import Interaction
from ..schemas.portfolio import (
    Dashboard, DashboardMetrics, DealDetail, DealPriority, Intelligence, MemoryCounts, PipelineStage,
    PortfolioSignal, RecentInteraction, Signal,
)
from ..schemas.signal import ConcernRecord, ObjectionRecord
from .signal_service import (
    CONCERN, NEGATION, NEGATIVE, OBJECTION, POSTPONEMENT, RESOLUTION, TOPIC,
)


CLOSED_STAGES = {"closed won", "closed lost"}


def _signals(history: list[Interaction], now: datetime) -> tuple[list[Signal], list[Signal], list[Signal]]:
    concerns: dict[str, Signal] = {}
    objections: dict[str, Signal] = {}
    risks = []
    postponed = []
    for record in history:
        text = record.content
        source = {
            "detail": text,
            "raised_at": record.timestamp,
            "source_interaction_ids": [str(record.id)],
        }
        for sentence in re.split(r"[.!?;\n]+", text):
            objection = OBJECTION.search(sentence)
            resolution = RESOLUTION.search(sentence)
            negative = NEGATION.search(sentence)
            if resolution and not negative and not objection:
                topic = (resolution["subject"] or resolution["object"]).lower()
                concerns.pop(topic, None)
                objections.pop(topic, None)
                continue

            topics = list(TOPIC.finditer(sentence))
            start, end = objection.span() if objection else (0, 0)
            closest = min(
                topics, key=lambda topic: max(start - topic.end(), topic.start() - end, 0),
                default=None,
            )
            topic = closest.group().lower() if closest else f"note-{record.id}"
            if CONCERN.search(sentence) and not negative:
                concerns[topic] = Signal(
                    id=f"concern-{record.id}-{topic}", label="Concern mentioned", category="general",
                    severity="medium", **source,
                )
            if not negative and (
                objection or (closest and "still pending" in sentence.casefold())
            ):
                objections[topic] = Signal(
                    id=f"objection-{record.id}-{topic}", label="Possible unresolved objection",
                    category="general", severity="high", **source,
                )
        if NEGATIVE.search(text) and not NEGATION.search(text):
            risks.append(Signal(
                id=f"feedback-{record.id}", label="Negative feedback mentioned", category="feedback",
                severity="medium", **source,
            ))
        if record.timestamp >= now - timedelta(days=30) and POSTPONEMENT.search(text) and not NEGATION.search(text):
            postponed.append(record)

    if len(postponed) >= 2:
        risks.append(Signal(
            id="repeated-postponements", label="Repeated postponement mentions",
            detail="Two or more interactions in the last 30 days mention a delay.",
            category="timing", severity="high", raised_at=postponed[-1].timestamp,
            source_interaction_ids=[str(record.id) for record in postponed],
        ))
    return list(concerns.values()), list(objections.values()), risks


def is_closed(deal: Deal) -> bool:
    return deal.stage.lower() in CLOSED_STAGES or deal.status.lower() in {"won", "lost"}


def _to_signal(record: ConcernRecord | ObjectionRecord) -> Signal:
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


def assess_deal(
    deal: Deal,
    history: list[Interaction],
    now: datetime,
    *,
    persisted_concerns: list[ConcernRecord] | None = None,
    persisted_objections: list[ObjectionRecord] | None = None,
) -> DealDetail:
    history = sorted(history, key=lambda record: (record.timestamp, record.id))
    last = history[-1] if history else None
    derived_concerns, derived_objections, risks = _signals(history, now)
    concerns = (
        [_to_signal(item) for item in persisted_concerns]
        if persisted_concerns is not None
        else derived_concerns
    )
    objections = (
        [_to_signal(item) for item in persisted_objections]
        if persisted_objections is not None
        else derived_objections
    )
    open_concerns = [item for item in concerns if item.status == "open"]
    open_objections = [item for item in objections if item.status == "open"]
    closed = is_closed(deal)
    last_activity = last.timestamp if last else deal.created_at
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
            source_interaction_ids=[str(last.id)] if last else [],
        ))
    risks.extend(open_objections)
    level = "Low"
    if not closed:
        if any(signal.severity == "high" for signal in risks):
            level = "High"
        elif risks:
            level = "Medium"

    fields = deal.model_dump()
    if level == "High":
        fields["status"] = "At Risk"
    return DealDetail(
        **fields,
        recorded_status=deal.status,
        last_interaction_at=last.timestamp if last else None,
        interaction_count=len(history),
        open_concerns=len(open_concerns),
        open_objections=len(open_objections),
        risk_level=level,
        interactions=history,
        concerns=concerns,
        objections=objections,
        risks=risks,
    )


def load_portfolio(
    database: WorkspaceDatabase, now: datetime, search: str = ""
) -> tuple[list[DealDetail], list[Interaction]]:
    history = database.list_portfolio_interactions()
    by_deal = defaultdict(list)
    for record in history:
        by_deal[record.deal_id].append(record)
    concerns_by_deal = defaultdict(list)
    for concern in database.list_concerns():
        concerns_by_deal[concern.deal_id].append(concern)
    objections_by_deal = defaultdict(list)
    for objection in database.list_objections():
        objections_by_deal[objection.deal_id].append(objection)
    deals = [
        assess_deal(
            deal,
            by_deal[deal.id],
            now,
            persisted_concerns=concerns_by_deal[deal.id],
            persisted_objections=objections_by_deal[deal.id],
        )
        for deal in database.list_deals()
        if search in deal.company_name.casefold() or search in (deal.owner_name or "").casefold()
    ]
    return deals, history


def build_dashboard(database: WorkspaceDatabase) -> Dashboard:
    now = datetime.now(UTC)
    deals, history = load_portfolio(database, now)
    deals.sort(key=lambda deal: (deal.last_interaction_at or deal.created_at, deal.id), reverse=True)
    active = [deal for deal in deals if not is_closed(deal)]
    at_risk = [deal for deal in active if deal.risk_level == "High"]
    priorities = sorted(
        (deal for deal in active if deal.risk_level in {"High", "Medium"}),
        key=lambda deal: (deal.risk_level == "High", deal.open_objections, deal.deal_value, deal.id),
        reverse=True,
    )
    stage_totals = defaultdict(list)
    for deal in deals:
        stage_totals[deal.stage].append(deal.deal_value)

    return Dashboard(
        metrics=DashboardMetrics(
            total_deals=len(deals),
            pipeline_value=sum(
                (deal.deal_value for deal in active),
                Decimal(0),
            ),
            at_risk_deals=len(at_risk),
            recent_activity=sum(record.timestamp >= now - timedelta(days=7) for record in history),
            won_value=sum(
                (deal.deal_value for deal in deals if deal.stage.lower() == "closed won"), Decimal(0)
            ),
            value_at_risk=sum((deal.deal_value for deal in at_risk), Decimal(0)),
        ),
        deals=deals,
        interactions=recent_interactions(deals, history, limit=6),
        pipeline=[
            PipelineStage(stage=stage, count=len(values), value=sum(values))
            for stage, values in stage_totals.items()
        ],
        priority_deals=[DealPriority(deal=deal, reasons=deal.risks) for deal in priorities[:8]],
    )


def recent_interactions(
    deals: list[DealDetail], history: list[Interaction], *, limit: int
) -> list[RecentInteraction]:
    companies = {deal.id: deal.company_name for deal in deals}
    recent = sorted(history, key=lambda record: (record.timestamp, record.id), reverse=True)
    return [
        RecentInteraction(
            **record.model_dump(exclude={"memory_status"}), company_name=companies[record.deal_id]
        )
        for record in recent[:limit]
    ]


def build_intelligence(database: WorkspaceDatabase) -> Intelligence:
    deals, history = load_portfolio(database, datetime.now(UTC))
    sync_counts = Counter(record.memory_sync_status for record in history)
    return Intelligence(
        deals=deals,
        concerns=[
            PortfolioSignal(**signal.model_dump(), deal_id=deal.id)
            for deal in deals for signal in deal.concerns if signal.status == "open"
        ],
        objections=[
            PortfolioSignal(**signal.model_dump(), deal_id=deal.id)
            for deal in deals for signal in deal.objections if signal.status == "open"
        ],
        interactions=recent_interactions(deals, history, limit=50),
        memory_sync=MemoryCounts(
            total=len(history),
            synced=sync_counts["synced"],
            pending=sync_counts["pending"],
            failed=sync_counts["failed"],
            not_configured=sync_counts["not_configured"],
        ),
    )
