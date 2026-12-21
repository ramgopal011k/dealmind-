from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, field_validator

from .deal import utc_timestamp


SignalStatus = Literal["open", "resolved", "dismissed"]
SignalSeverity = Literal["low", "medium", "high"]


class _PersistedSignal(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: UUID
    workspace_id: UUID
    deal_id: UUID
    label: str
    detail: str
    severity: SignalSeverity
    status: SignalStatus
    quote: str
    source_interaction_id: UUID
    owner_id: UUID | None = None
    due_date: date | None = None
    fingerprint: str
    created_at: datetime
    updated_at: datetime

    _normalize_created = field_validator("created_at")(utc_timestamp)
    _normalize_updated = field_validator("updated_at")(utc_timestamp)


class ConcernRecord(_PersistedSignal):
    category: str


class ObjectionRecord(_PersistedSignal):
    pass
