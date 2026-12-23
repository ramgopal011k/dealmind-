from datetime import UTC, datetime, timedelta

from ..database import WorkspaceDatabase
from ..schemas.nudge import NudgeItem, NudgesResponse
from .portfolio_service import _local_today, is_closed


STALE_DEAL_DAYS = 14


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def build_nudges(
    database: WorkspaceDatabase,
    now: datetime | None = None,
    stale_days: int = STALE_DEAL_DAYS,
) -> NudgesResponse:
    current = _ensure_utc(now or datetime.now(UTC))
    local_today = _local_today(current, database.get_workspace_timezone())
    stale_cutoff = current - timedelta(days=stale_days)

    deals = [deal for deal in database.list_deals() if not is_closed(deal)]
    if not deals:
        return NudgesResponse(stale_days=stale_days, count=0, items=[])

    deals_by_id = {deal.id: deal for deal in deals}
    stats_by_deal = database.interaction_stats_by_deal()
    open_objections = database.list_objections(status="open")
    open_commitments = database.list_commitments(status="open")

    items: list[NudgeItem] = []

    for deal in deals:
        stats = stats_by_deal.get(deal.id)
        last_activity = _ensure_utc(stats.last_interaction_at if stats is not None else deal.created_at)
        if last_activity < stale_cutoff:
            silent_days = max(stale_days, (current - last_activity).days)
            items.append(
                NudgeItem(
                    id=f"stale-{deal.id}",
                    kind="stale_deal",
                    deal_id=deal.id,
                    company_name=deal.company_name,
                    title=f"No activity for {silent_days} days",
                    detail=f"Last interaction was more than {stale_days} days ago.",
                    severity="medium",
                    occurred_at=last_activity,
                )
            )

    for obj in open_objections:
        deal = deals_by_id.get(obj.deal_id)
        if deal is None or obj.severity != "high":
            continue
        items.append(
            NudgeItem(
                id=f"objection-{obj.id}",
                kind="high_risk_objection",
                deal_id=deal.id,
                company_name=deal.company_name,
                title=obj.label,
                detail=obj.quote or obj.detail or "Open high-risk objection.",
                severity="high",
                occurred_at=_ensure_utc(obj.updated_at or obj.created_at),
            )
        )

    for cmt in open_commitments:
        deal = deals_by_id.get(cmt.deal_id)
        if deal is None or cmt.due_date is None or cmt.due_date >= local_today:
            continue
        days_overdue = (local_today - cmt.due_date).days
        direction_label = "Our commitment" if cmt.direction == "ours" else "Customer commitment"
        items.append(
            NudgeItem(
                id=f"commitment-{cmt.id}",
                kind="overdue_commitment",
                deal_id=deal.id,
                company_name=deal.company_name,
                title=f"{direction_label} overdue ({days_overdue}d)",
                detail=cmt.label,
                severity="high" if cmt.direction == "ours" else "medium",
                occurred_at=_ensure_utc(cmt.updated_at or cmt.created_at),
            )
        )

    items.sort(
        key=lambda item: (item.severity == "high", item.occurred_at),
        reverse=True,
    )
    return NudgesResponse(stale_days=stale_days, count=len(items), items=items)
