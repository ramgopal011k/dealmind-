import logging
from asyncio import wait_for
from uuid import UUID

from aiohttp import ClientError
from fastapi import Request
from hindsight_client import Hindsight
from hindsight_client_api.exceptions import ApiException
from pydantic import ValidationError
from sqlalchemy.exc import SQLAlchemyError
from starlette.concurrency import run_in_threadpool

from ..config import Settings
from ..database import WorkspaceDatabase
from ..schemas.interaction import Interaction, MemorySyncStatus


logger = logging.getLogger(__name__)
MAX_INTERACTIONS = 20
MAX_RECALLED_INTERACTIONS = 8
HINDSIGHT_ERRORS = (ApiException, ClientError, TimeoutError, ValidationError)


def original_history(
    history: list[Interaction], document_ids: tuple[str, ...] = ()
) -> list[Interaction]:
    """Prioritize recent notes and recalled sources while sending only original records."""
    recent = sorted(history, key=lambda record: (record.timestamp, record.id), reverse=True)
    by_document = {f"interaction-{record.id}": record for record in recent}
    by_document.update({
        f"interaction-{record.legacy_id}": record for record in recent if record.legacy_id is not None
    })
    matched = {
        by_document[document_id].id: by_document[document_id]
        for document_id in document_ids
        if document_id in by_document
    }
    prioritized = {
        record.id: record
        for record in [*recent[:4], *list(matched.values())[:MAX_RECALLED_INTERACTIONS], *recent]
    }
    remaining_bytes = 60_000
    selected = []
    for record in prioritized.values():
        size = len(record.content.encode("utf-8"))
        if size > remaining_bytes:
            continue
        remaining_bytes -= size
        selected.append(record)
        if len(selected) == MAX_INTERACTIONS:
            break
    return sorted(selected, key=lambda record: (record.timestamp, record.id))


class MemoryService:
    def __init__(self, settings: Settings):
        self.client = None
        if settings.hindsight_api_key:
            self.client = Hindsight(
                base_url=str(settings.hindsight_api_url),
                api_key=settings.hindsight_api_key.get_secret_value(),
                timeout=12.0,
                max_attempts=1,
                user_agent="dealmind",
            )

    @property
    def initial_status(self) -> MemorySyncStatus:
        return "pending" if self.client is not None else "not_configured"

    async def close(self) -> None:
        if self.client is not None:
            await self.client.aclose()

    async def sync(self, database: WorkspaceDatabase, record: Interaction) -> Interaction:
        if self.client is None:
            return record
        try:
            bank_id = await run_in_threadpool(database.ensure_memory_bank, record.deal_id)
            try:
                result = await self.client.aretain(
                    bank_id=bank_id,
                    content=record.content,
                    timestamp=record.timestamp,
                    document_id=f"interaction-{record.id}",
                )
                status = "synced" if result.success else "failed"
            except HINDSIGHT_ERRORS as error:
                logger.warning("Hindsight retain failed (%s)", type(error).__name__)
                status = "failed"
            return await run_in_threadpool(database.update_memory_status, record.id, status)
        except SQLAlchemyError as error:
            # The original interaction has already committed and can still be used.
            logger.warning("Hindsight sync state could not be recorded (%s)", type(error).__name__)
            return record

    async def context(
        self, database: WorkspaceDatabase, deal_id: UUID, history: list[Interaction], query: str
    ) -> list[Interaction]:
        history = [record for record in history if record.deal_id == deal_id]
        if self.client is None or not history:
            return original_history(history)
        try:
            bank_id = await run_in_threadpool(database.get_memory_bank, deal_id)
            if bank_id is None:
                return original_history(history)
            response = await wait_for(
                self.client.arecall(
                    bank_id=bank_id,
                    query=query,
                    types=["world", "experience"],
                    max_tokens=500,
                    budget="low",
                ),
                timeout=3.0,
            )
            document_ids = tuple(item.document_id for item in response.results if item.document_id)
        except (*HINDSIGHT_ERRORS, SQLAlchemyError) as error:
            logger.warning("Hindsight recall failed (%s)", type(error).__name__)
            return original_history(history)
        return original_history(history, document_ids)


def get_memory(request: Request) -> MemoryService:
    return request.app.state.memory
