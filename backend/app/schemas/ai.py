from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


INSUFFICIENT_RECORDS = "The available records do not establish the answer."
BriefGenerationMode = Literal["ai", "deterministic"]
BriefStatus = Literal["ready", "updating", "stale"]


class AskRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    question: str = Field(min_length=1, max_length=2_000)


class InteractionReference(BaseModel):
    interaction_id: UUID
    quote: str
    date: datetime
    type: str
    contact_id: UUID | None = None
    contact_name: str | None = None


class BriefingFinding(BaseModel):
    label: str
    source_interaction_ids: list[str]


class BriefingCommitment(BaseModel):
    id: UUID
    direction: Literal["ours", "theirs"]
    status: Literal["open", "done", "dismissed"]
    label: str
    quote: str
    due_date: str | None = None
    source_interaction_id: UUID


class Answer(BaseModel):
    deal_id: UUID
    answer: str = INSUFFICIENT_RECORDS
    supporting_interaction_ids: list[UUID] = Field(default_factory=list)
    evidence: list[InteractionReference] = Field(default_factory=list)


class Briefing(BaseModel):
    deal_id: UUID
    generated_at: datetime
    risk_level: str
    customer_overview: str
    previous_concerns: list[BriefingFinding] = Field(default_factory=list)
    unresolved_objections: list[BriefingFinding] = Field(default_factory=list)
    commitments: list[BriefingCommitment] = Field(default_factory=list)
    recent_developments: list[str] = Field(default_factory=list)
    suggested_questions: list[str] = Field(default_factory=list)
    recommendations: list[str] = Field(default_factory=list)
    supporting_interaction_ids: list[UUID] = Field(default_factory=list)
    references: list[InteractionReference] = Field(default_factory=list)
    generation_mode: BriefGenerationMode = "ai"
    status: BriefStatus = "ready"
    is_stale: bool = False
