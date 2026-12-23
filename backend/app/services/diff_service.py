from datetime import UTC, datetime
from uuid import UUID

from ..database import WorkspaceDatabase
from ..schemas.diff import (
    DiffCommitmentItem,
    DiffDealEventItem,
    DiffInteractionItem,
    DiffSignalItem,
    WhatChangedDiff,
)


FIRST_MEETING_MESSAGE = "First meeting — no previous baseline yet."


def _as_utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def compute_what_changed(database: WorkspaceDatabase, deal_id: UUID) -> WhatChangedDiff:
    interactions = sorted(
        database.list_interactions(deal_id),
        key=lambda item: (_as_utc(item.timestamp), item.id),
    )
    concerns = database.list_concerns(deal_id)
    objections = database.list_objections(deal_id)
    commitments = database.list_commitments(deal_id)
    deal_events = database.list_deal_events(deal_id)
    brief_generated_at = database.get_brief_generated_at(deal_id)

    meetings = [i for i in interactions if i.interaction_type in {"call", "meeting"}]

    anchor_type = "none"
    anchor_at: datetime | None = None
    anchor_interaction_id: UUID | None = None

    if len(meetings) >= 2:
        anchor_meeting = meetings[-2]
        anchor_type = "previous_meeting"
        anchor_at = _as_utc(anchor_meeting.timestamp)
        anchor_interaction_id = anchor_meeting.id
    elif len(meetings) == 1:
        only_meeting_ts = _as_utc(meetings[0].timestamp)
        has_later_record = (
            any(_as_utc(i.timestamp) > only_meeting_ts for i in interactions)
            or any(_as_utc(e["created_at"]) > only_meeting_ts for e in deal_events)
            or any(_as_utc(s.updated_at) > only_meeting_ts for s in concerns + objections)
            or any(_as_utc(c.updated_at) > only_meeting_ts for c in commitments)
        )
        if has_later_record:
            anchor_type = "previous_meeting"
            anchor_at = only_meeting_ts
            anchor_interaction_id = meetings[0].id
        elif brief_generated_at is not None:
            anchor_type = "previous_brief"
            anchor_at = _as_utc(brief_generated_at)
    elif brief_generated_at is not None:
        anchor_type = "previous_brief"
        anchor_at = _as_utc(brief_generated_at)

    if anchor_at is None:
        return WhatChangedDiff(
            deal_id=deal_id,
            has_baseline=False,
            anchor_type="none",
            message=FIRST_MEETING_MESSAGE,
        )

    new_interactions = [
        DiffInteractionItem(
            id=i.id,
            interaction_type=i.interaction_type,
            title=i.title,
            timestamp=_as_utc(i.timestamp),
        )
        for i in interactions
        if _as_utc(i.timestamp) > anchor_at
    ]

    def split_signals(records):
        opened: list[DiffSignalItem] = []
        resolved: list[DiffSignalItem] = []
        for record in records:
            item = DiffSignalItem(
                id=record.id,
                label=record.label,
                status=record.status,
                severity=record.severity,
                quote=record.quote,
                source_interaction_id=record.source_interaction_id,
            )
            if record.status == "open" and _as_utc(record.created_at) > anchor_at:
                opened.append(item)
            elif record.status in {"resolved", "dismissed"} and _as_utc(record.updated_at) > anchor_at:
                resolved.append(item)
        return opened, resolved

    opened_concerns, resolved_concerns = split_signals(concerns)
    opened_objections, resolved_objections = split_signals(objections)

    opened_commitments: list[DiffCommitmentItem] = []
    completed_commitments: list[DiffCommitmentItem] = []
    for c in commitments:
        item = DiffCommitmentItem(
            id=c.id,
            direction=c.direction,
            status=c.status,
            label=c.label,
            due_date=c.due_date.isoformat() if c.due_date else None,
            source_interaction_id=c.source_interaction_id,
        )
        if c.status == "open" and _as_utc(c.created_at) > anchor_at:
            opened_commitments.append(item)
        elif c.status in {"done", "dismissed"} and _as_utc(c.updated_at) > anchor_at:
            completed_commitments.append(item)

    deal_changes = [
        DiffDealEventItem(
            id=e["id"],
            field=e["field"],
            old_value=e["old_value"],
            new_value=e["new_value"],
            created_at=_as_utc(e["created_at"]),
        )
        for e in deal_events
        if _as_utc(e["created_at"]) > anchor_at
    ]

    label = "previous meeting" if anchor_type == "previous_meeting" else "last brief"
    total_changes = (
        len(new_interactions)
        + len(opened_concerns)
        + len(resolved_concerns)
        + len(opened_objections)
        + len(resolved_objections)
        + len(opened_commitments)
        + len(completed_commitments)
        + len(deal_changes)
    )
    message = (
        f"No changes since {label}."
        if total_changes == 0
        else f"{total_changes} change{'s' if total_changes != 1 else ''} since {label}."
    )

    return WhatChangedDiff(
        deal_id=deal_id,
        has_baseline=True,
        anchor_type=anchor_type,
        anchor_at=anchor_at,
        anchor_interaction_id=anchor_interaction_id,
        message=message,
        new_interactions=new_interactions,
        opened_concerns=opened_concerns,
        resolved_concerns=resolved_concerns,
        opened_objections=opened_objections,
        resolved_objections=resolved_objections,
        opened_commitments=opened_commitments,
        completed_commitments=completed_commitments,
        deal_changes=deal_changes,
    )
