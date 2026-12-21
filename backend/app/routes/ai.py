from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from ..database import current_account_id
from ..schemas.ai import Answer, AskRequest, Briefing
from ..services.llm_service import LLMService
from ..services.memory_service import MemoryService, get_memory
from ..services.quota_service import QuotaLimits, consume_quota
from .deals import DatabaseDependency, RequestedDeal, get_deal


router = APIRouter(prefix="/deals/{deal_id}", tags=["ai"])


def get_llm(request: Request) -> LLMService:
    return request.app.state.llm


def get_quota_limits(request: Request) -> QuotaLimits:
    return request.app.state.quota_limits


LLMDependency = Annotated[LLMService, Depends(get_llm)]
MemoryDependency = Annotated[MemoryService, Depends(get_memory)]
QuotaLimitsDependency = Annotated[QuotaLimits, Depends(get_quota_limits)]
AccountIdDependency = Annotated[UUID | None, Depends(current_account_id)]


@router.post("/briefing")
async def briefing(
    deal: RequestedDeal,
    database: DatabaseDependency,
    llm: LLMDependency,
    memory: MemoryDependency,
    user_id: AccountIdDependency,
    quota_limits: QuotaLimitsDependency,
) -> Briefing:
    # Tests that override only current_workspace (without an account/profile row) get user_id=None.
    if user_id is not None:
        await run_in_threadpool(
            consume_quota, database, user_id, "manual_brief", quota_limits.manual_brief
        )
    detail = await run_in_threadpool(get_deal, deal, database)
    history = await memory.context(
        database, deal.id, detail.interactions,
        "Customer concerns, unresolved objections, purchase delays, and recent developments",
    )
    return await run_in_threadpool(llm.briefing, deal, history, detail.risk_level.lower())


@router.post("/ask")
async def ask(
    body: AskRequest,
    deal: RequestedDeal,
    database: DatabaseDependency,
    llm: LLMDependency,
    memory: MemoryDependency,
    user_id: AccountIdDependency,
    quota_limits: QuotaLimitsDependency,
) -> Answer:
    # Tests that override only current_workspace (without an account/profile row) get user_id=None.
    if user_id is not None:
        await run_in_threadpool(consume_quota, database, user_id, "ask", quota_limits.ask)
    records = await run_in_threadpool(database.list_interactions, deal.id)
    history = await memory.context(database, deal.id, records, body.question)
    return await run_in_threadpool(llm.answer, deal, history, body.question)
