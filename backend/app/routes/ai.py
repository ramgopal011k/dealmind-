from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from starlette.concurrency import run_in_threadpool

from ..database import current_account_id
from ..schemas.ai import Answer, AskRequest, Briefing
from ..services.brief_service import (
    build_deterministic_brief,
    generate_and_save_brief,
    get_brief,
    interaction_cursor,
    is_brief_updating_expired,
    mark_brief_updating,
    reclaim_updating_brief,
    save_brief,
)
from ..services.llm_service import LLMService
from ..services.memory_service import MemoryService, get_memory
from ..services.portfolio_service import assess_deal
from ..services.quota_service import QuotaLimits, consume_quota
from .deals import DatabaseDependency, RequestedDeal
from datetime import UTC, datetime


router = APIRouter(prefix="/deals/{deal_id}", tags=["ai"])


def get_llm(request: Request) -> LLMService:
    return request.app.state.llm


def get_quota_limits(request: Request) -> QuotaLimits:
    return request.app.state.quota_limits


LLMDependency = Annotated[LLMService, Depends(get_llm)]
MemoryDependency = Annotated[MemoryService, Depends(get_memory)]
QuotaLimitsDependency = Annotated[QuotaLimits, Depends(get_quota_limits)]
AccountIdDependency = Annotated[UUID | None, Depends(current_account_id)]


@router.get("/brief")
async def read_brief(
    deal: RequestedDeal,
    database: DatabaseDependency,
    llm: LLMDependency,
    memory: MemoryDependency,
    user_id: AccountIdDependency,
    quota_limits: QuotaLimitsDependency,
    background_tasks: BackgroundTasks,
) -> Briefing:
    history = await run_in_threadpool(database.list_interactions, deal.id)
    existing = await run_in_threadpool(get_brief, database, deal.id, interactions=history)
    can_refresh_ai = bool(history) and llm.client is not None

    if existing is not None:
        if existing.status == "updating":
            if can_refresh_ai:
                reclaimed = await run_in_threadpool(reclaim_updating_brief, database, deal.id)
                if reclaimed:
                    background_tasks.add_task(
                        generate_and_save_brief,
                        database,
                        deal.id,
                        user_id,
                        llm,
                        memory,
                        quota_limits,
                        bucket="auto_brief",
                    )
                return existing
            if not await run_in_threadpool(is_brief_updating_expired, database, deal.id):
                return existing
        elif not existing.is_stale:
            return existing

        if existing.status != "updating" and can_refresh_ai:
            await run_in_threadpool(mark_brief_updating, database, deal.id)
            background_tasks.add_task(
                generate_and_save_brief,
                database,
                deal.id,
                user_id,
                llm,
                memory,
                quota_limits,
                bucket="auto_brief",
            )
            return existing.model_copy(update={"status": "updating", "is_stale": True})

        concerns = await run_in_threadpool(database.list_concerns, deal.id)
        objections = await run_in_threadpool(database.list_objections, deal.id)
        latest_id, count = interaction_cursor(history)
        detail = assess_deal(deal, history, datetime.now(UTC), concerns=concerns, objections=objections)
        rebuilt = build_deterministic_brief(
            deal, history, concerns, objections, risk_level=detail.risk_level.lower(), status="ready"
        )
        return await run_in_threadpool(
            save_brief,
            database,
            deal.id,
            rebuilt,
            source_latest_interaction_id=latest_id,
            source_interaction_count=count,
            generation_mode="deterministic",
            status="ready",
        )

    concerns = await run_in_threadpool(database.list_concerns, deal.id)
    objections = await run_in_threadpool(database.list_objections, deal.id)
    latest_id, count = interaction_cursor(history)
    detail = assess_deal(deal, history, datetime.now(UTC), concerns=concerns, objections=objections)
    initial_status = "updating" if can_refresh_ai else "ready"
    initial = build_deterministic_brief(
        deal,
        history,
        concerns,
        objections,
        risk_level=detail.risk_level.lower(),
        status=initial_status,
    )
    persisted = await run_in_threadpool(
        save_brief,
        database,
        deal.id,
        initial,
        source_latest_interaction_id=latest_id,
        source_interaction_count=count,
        generation_mode="deterministic",
        status=initial_status,
    )
    if can_refresh_ai:
        background_tasks.add_task(
            generate_and_save_brief,
            database,
            deal.id,
            user_id,
            llm,
            memory,
            quota_limits,
            bucket="auto_brief",
        )
    return persisted


@router.post("/briefing")
async def briefing(
    deal: RequestedDeal,
    database: DatabaseDependency,
    llm: LLMDependency,
    memory: MemoryDependency,
    user_id: AccountIdDependency,
    quota_limits: QuotaLimitsDependency,
) -> Briefing:
    saved = await generate_and_save_brief(
        database,
        deal.id,
        user_id,
        llm,
        memory,
        quota_limits,
        bucket="manual_brief",
    )
    return saved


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
