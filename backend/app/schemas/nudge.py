from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict


NudgeKind = Literal["stale_deal", "overdue_commitment", "high_risk_objection"]
NudgeSeverity = Literal["medium", "high"]


class NudgeItem(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    kind: NudgeKind
    deal_id: UUID
    company_name: str
    title: str
    detail: str
    severity: NudgeSeverity
    occurred_at: datetime


class NudgesResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")

    stale_days: int
    count: int
    items: list[NudgeItem]
