from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, field_serializer

from .commitment import CommitmentRecord
from .contact import DealContact
from .deal import Deal
from .interaction import Interaction
from .signal import SignalSeverity, SignalStatus


class Signal(BaseModel):
    id: str
    label: str
    detail: str
    category: str
    severity: SignalSeverity
    status: SignalStatus = "open"
    quote: str | None = None
    source_interaction_id: str | None = None
    contact_id: UUID | None = None
    contact_name: str | None = None
    owner_id: UUID | None = None
    owner_name: str | None = None
    due_date: date | None = None
    raised_at: datetime
    updated_at: datetime | None = None
    source_interaction_ids: list[str]


class DealSummary(Deal):
    currency: Literal["INR"] = "INR"
    recorded_status: str
    last_interaction_at: datetime | None
    interaction_count: int
    open_concerns: int
    open_objections: int
    open_commitments: int = 0
    overdue_ours_commitments: int = 0
    overdue_theirs_commitments: int = 0
    next_overdue_ours_label: str | None = None
    next_overdue_theirs_label: str | None = None
    risk_level: Literal["Low", "Medium", "High"]


class DealDetail(DealSummary):
    interactions: list[Interaction]
    concerns: list[Signal]
    objections: list[Signal]
    commitments: list[CommitmentRecord] = []
    risks: list[Signal]
    contacts: list[DealContact] = []
    unrecognized_speakers: list[str] = []


class RecentInteraction(Interaction):
    company_name: str


class PortfolioSignal(Signal):
    deal_id: UUID


class DealPriority(BaseModel):
    deal: DealSummary
    reasons: list[Signal]


class MemoryCounts(BaseModel):
    total: int
    synced: int
    pending: int
    failed: int
    not_configured: int


class Intelligence(BaseModel):
    deals: list[DealSummary]
    concerns: list[PortfolioSignal]
    objections: list[PortfolioSignal]
    interactions: list[RecentInteraction]
    memory_sync: MemoryCounts


class DashboardMetrics(BaseModel):
    total_deals: int
    pipeline_value: Decimal
    at_risk_deals: int
    recent_activity: int
    won_value: Decimal
    value_at_risk: Decimal

    @field_serializer("pipeline_value", "won_value", "value_at_risk", when_used="json")
    def serialize_values(self, value: Decimal) -> float:
        return float(value)


class PipelineStage(BaseModel):
    stage: str
    count: int
    value: Decimal

    @field_serializer("value", when_used="json")
    def serialize_value(self, value: Decimal) -> float:
        return float(value)


class Dashboard(BaseModel):
    metrics: DashboardMetrics
    deals: list[DealSummary]
    interactions: list[RecentInteraction]
    pipeline: list[PipelineStage]
    priority_deals: list[DealPriority]
