from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import (
    AliasChoices, AwareDatetime, BaseModel, ConfigDict, Field, computed_field, field_validator,
)

from ..services.transcript_service import MAX_TRANSCRIPT_BYTES
from .deal import utc_timestamp


MemorySyncStatus = Literal["not_configured", "pending", "synced", "failed"]
InteractionType = Literal["note", "call", "email", "meeting"]


class InteractionFields(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    interaction_type: InteractionType = Field(
        default="note",
        validation_alias=AliasChoices("interaction_type", "type"),
    )
    title: str = Field(default="", max_length=200)
    content: str = Field(min_length=1, max_length=10_000)


class InteractionCreate(InteractionFields):
    date: AwareDatetime | None = None


class Interaction(InteractionFields):
    model_config = ConfigDict(extra="ignore")

    id: UUID
    deal_id: UUID
    content: str = Field(min_length=1, max_length=MAX_TRANSCRIPT_BYTES)
    timestamp: datetime
    memory_sync_status: MemorySyncStatus
    legacy_id: int | None = Field(default=None, exclude=True)

    _normalize_timestamp = field_validator("timestamp")(utc_timestamp)

    @computed_field
    @property
    def memory_status(self) -> Literal["pending", "synced", "failed"]:
        if self.memory_sync_status == "not_configured":
            return "synced"
        return self.memory_sync_status
