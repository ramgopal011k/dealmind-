from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field


AnchorType = Literal["previous_meeting", "previous_brief", "none"]


class DiffInteractionItem(BaseModel):
    id: UUID
    interaction_type: str
    title: str
    timestamp: datetime


class DiffSignalItem(BaseModel):
    id: UUID
    label: str
    status: str
    severity: str
    quote: str
    source_interaction_id: UUID


class DiffCommitmentItem(BaseModel):
    id: UUID
    direction: str
    status: str
    label: str
    due_date: str | None = None
    source_interaction_id: UUID


class DiffDealEventItem(BaseModel):
    id: UUID
    field: str
    old_value: str | None = None
    new_value: str | None = None
    created_at: datetime


class WhatChangedDiff(BaseModel):
    deal_id: UUID
    has_baseline: bool
    anchor_type: AnchorType
    anchor_at: datetime | None = None
    anchor_interaction_id: UUID | None = None
    message: str
    new_interactions: list[DiffInteractionItem] = Field(default_factory=list)
    opened_concerns: list[DiffSignalItem] = Field(default_factory=list)
    resolved_concerns: list[DiffSignalItem] = Field(default_factory=list)
    opened_objections: list[DiffSignalItem] = Field(default_factory=list)
    resolved_objections: list[DiffSignalItem] = Field(default_factory=list)
    opened_commitments: list[DiffCommitmentItem] = Field(default_factory=list)
    completed_commitments: list[DiffCommitmentItem] = Field(default_factory=list)
    deal_changes: list[DiffDealEventItem] = Field(default_factory=list)
