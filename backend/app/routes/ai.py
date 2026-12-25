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
from ..services.contact_service import attribute_quote_speaker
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


def _attribute_references(refs, history, contacts):
    if not refs:
        return refs
    by_id = {record.id: record for record in history}
    updated = []
    for ref in refs:
        interaction = by_id.get(ref.interaction_id)
        speaker = (
            attribute_quote_speaker(interaction.content, ref.quote, contacts)
            if interaction is not None and contacts
            else None
        )
        updated.append(
            ref.model_copy(
                update={
                    "contact_id": speaker.contact_id if speaker is not None else None,
                    "contact_name": speaker.contact_name if speaker is not None else None,
                }
            )
        )
    return updated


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
    contacts = await run_in_threadpool(database.list_deal_contacts, deal.id)
    existing = await run_in_threadpool(get_brief, database, deal.id, interactions=history)
    can_refresh_ai = bool(history) and llm.is_configured

    def with_attribution(result: Briefing) -> Briefing:
        return result.model_copy(
            update={"references": _attribute_references(result.references, history, contacts)}
        )

    if existing is not None:
        if existing.status == "updating":
            if can_refresh_ai:
                reclaimed = await run_in_threadpool(
                    reclaim_updating_brief,
                    database,
                    deal.id,
                    timeout=llm.brief_updating_timeout,
                )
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
                return with_attribution(existing)
            if not await run_in_threadpool(
                is_brief_updating_expired,
                database,
                deal.id,
                timeout=llm.brief_updating_timeout,
            ):
                return with_attribution(existing)
        elif not existing.is_stale:
            return with_attribution(existing)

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
            return with_attribution(existing.model_copy(update={"status": "updating", "is_stale": True}))

        concerns = await run_in_threadpool(database.list_concerns, deal.id)
        objections = await run_in_threadpool(database.list_objections, deal.id)
        latest_id, count = interaction_cursor(history)
        detail = assess_deal(deal, history, datetime.now(UTC), concerns=concerns, objections=objections)
        rebuilt = build_deterministic_brief(
            deal, history, concerns, objections, risk_level=detail.risk_level.lower(), status="ready"
        )
        saved = await run_in_threadpool(
            save_brief,
            database,
            deal.id,
            rebuilt,
            source_latest_interaction_id=latest_id,
            source_interaction_count=count,
            generation_mode="deterministic",
            status="ready",
        )
        return with_attribution(saved)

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
    return with_attribution(persisted)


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
    history = await run_in_threadpool(database.list_interactions, deal.id)
    contacts = await run_in_threadpool(database.list_deal_contacts, deal.id)
    return saved.model_copy(
        update={"references": _attribute_references(saved.references, history, contacts)}
    )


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
    result = await run_in_threadpool(llm.answer, deal, history, body.question)
    contacts = await run_in_threadpool(database.list_deal_contacts, deal.id)
    return result.model_copy(
        update={"evidence": _attribute_references(result.evidence, records, contacts)}
    )
