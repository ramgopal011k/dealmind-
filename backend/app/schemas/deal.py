from datetime import UTC, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import AliasChoices, BaseModel, ConfigDict, Field, field_serializer, field_validator


DealStage = Literal["Discovery", "Qualification", "Proposal", "Negotiation", "Closed Won", "Closed Lost"]
DealStatus = Literal["New", "On Track", "At Risk", "Stalled", "Won", "Lost"]


def utc_timestamp(value: datetime) -> datetime:
    # SQLite restores timestamps without a timezone. Writes are always in UTC.
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


class DealCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    company_name: str = Field(
        min_length=1, max_length=200, validation_alias=AliasChoices("company_name", "company")
    )
    deal_value: Decimal = Field(
        ge=0, max_digits=12, decimal_places=2, validation_alias=AliasChoices("deal_value", "value")
    )
    stage: DealStage
    status: DealStatus
    owner_id: UUID | None = Field(default=None, validation_alias=AliasChoices("owner_id", "owner"))
    industry: str | None = Field(default=None, max_length=200)
    location: str | None = Field(default=None, max_length=200)
    employees: str | None = Field(default=None, max_length=80)
    website: str | None = Field(default=None, max_length=2048)
    summary: str | None = Field(default=None, max_length=10_000)
    health_score: int | None = Field(default=None, ge=0, le=100)


class Deal(DealCreate):
    model_config = ConfigDict(extra="ignore")

    id: UUID
    owner_name: str | None = None
    created_at: datetime
    updated_at: datetime

    _normalize_timestamp = field_validator("created_at", "updated_at")(utc_timestamp)

    @field_serializer("deal_value", when_used="json")
    def serialize_deal_value(self, value: Decimal) -> float:
        return float(value)
