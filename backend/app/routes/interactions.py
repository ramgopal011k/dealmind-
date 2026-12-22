from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends
from starlette.concurrency import run_in_threadpool

from ..schemas.interaction import Interaction, InteractionCreate
from ..services.brief_service import generate_and_save_brief, mark_brief_stale
from ..services.commitment_service import persist_interaction_commitments
from ..services.memory_service import MemoryService, get_memory
from ..services.signal_service import persist_interaction_signals
from .ai import AccountIdDependency, LLMDependency, QuotaLimitsDependency
from .deals import DatabaseDependency, RequestedDeal


router = APIRouter(prefix="/deals/{deal_id}", tags=["interactions"])


@router.get("/notes")
@router.get("/interactions")
def list_notes(deal: RequestedDeal, database: DatabaseDependency) -> list[Interaction]:
    return database.list_interactions(deal.id)


@router.post("/notes", status_code=201)
@router.post("/interactions", status_code=201)
async def create_note(
    note: InteractionCreate,
    deal: RequestedDeal,
    database: DatabaseDependency,
    memory: Annotated[MemoryService, Depends(get_memory)],
    background_tasks: BackgroundTasks,
    llm: LLMDependency,
    user_id: AccountIdDependency,
    quota_limits: QuotaLimitsDependency,
) -> Interaction:
    record = await run_in_threadpool(database.create_interaction, deal.id, note, memory.initial_status)
    await run_in_threadpool(persist_interaction_signals, database, record)
    await run_in_threadpool(persist_interaction_commitments, database, record)
    await run_in_threadpool(mark_brief_stale, database, deal.id)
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
    return await memory.sync(database, record)
