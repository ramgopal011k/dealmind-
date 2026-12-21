from typing import Annotated

from fastapi import APIRouter, Depends
from starlette.concurrency import run_in_threadpool

from ..schemas.interaction import Interaction, InteractionCreate
from ..services.memory_service import MemoryService, get_memory
from ..services.signal_service import persist_interaction_signals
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
) -> Interaction:
    record = await run_in_threadpool(database.create_interaction, deal.id, note, memory.initial_status)
    await run_in_threadpool(persist_interaction_signals, database, record)
    return await memory.sync(database, record)
