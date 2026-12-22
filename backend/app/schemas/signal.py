from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import AliasChoices, BaseModel, ConfigDict, Field, field_validator, model_validator

from .deal import utc_timestamp


SignalStatus = Literal["open", "resolved", "dismissed"]
SignalSeverity = Literal["low", "medium", "high"]


class _SignalUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    status: SignalStatus | None = None
    label: str | None = Field(default=None, min_length=1, max_length=200)
    detail: str | None = Field(default=None, max_length=10_000)
    owner_id: UUID | None = Field(default=None, validation_alias=AliasChoices("owner_id", "owner"))
    due_date: date | None = None

    @model_validator(mode="after")
    def reject_null_required_fields(self):
        for field_name in ("status", "label", "detail"):
            if field_name in self.model_fields_set and getattr(self, field_name) is None:
                raise ValueError(f"{field_name} cannot be null")
        return self


class ConcernUpdate(_SignalUpdate):
    pass


class ObjectionUpdate(_SignalUpdate):
    pass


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
    owner_name: str | None = None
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
