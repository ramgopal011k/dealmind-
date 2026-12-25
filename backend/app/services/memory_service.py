import logging
import re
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
MAX_CONTEXT_BYTES = 60_000
MIN_EXCERPT_BYTES = 200
HINDSIGHT_ERRORS = (ApiException, ClientError, TimeoutError, ValidationError)

_STOP_WORDS = frozenset({
    "a", "an", "and", "are", "as", "at", "be", "but", "by", "did", "do", "does",
    "for", "from", "had", "has", "have", "how", "in", "is", "it", "of", "on",
    "or", "the", "their", "them", "they", "this", "to", "was", "were", "what",
    "when", "where", "which", "who", "why", "will", "with",
})
_TOKEN_RE = re.compile(r"[a-z0-9]+")
_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+")
_SIGNAL_RE = re.compile(
    r"\b(?:security|compliance|privacy|budget|pricing|legal|contract|procurement|"
    r"objections?|concerns?|blocked|postponed|deferred|delayed|risk|discount|msa|"
    r"soc\s*2|data\s+residency|deadline|due|approve|approved|sign|signing|signed|"
    r"agreed|promised|redlines?|send|share|review|will|'ll|’ll)\b",
    re.I,
)


def _utf8_size(text: str) -> int:
    return len(text.encode("utf-8"))


def _truncate_utf8(text: str, max_bytes: int) -> str:
    if max_bytes <= 0:
        return ""
    encoded = text.encode("utf-8")
    if len(encoded) <= max_bytes:
        return text
    truncated = encoded[:max_bytes].decode("utf-8", errors="ignore")
    last_space = truncated.rfind(" ")
    if last_space > len(truncated) // 2:
        return truncated[:last_space].rstrip()
    return truncated.rstrip()


def _split_verbatim_chunks(content: str, budget_bytes: int) -> list[str]:
    chunks: list[str] = []
    for raw_line in content.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        if _utf8_size(line) <= budget_bytes:
            chunks.append(line)
        else:
            for sentence in _SENTENCE_SPLIT_RE.split(line):
                cleaned = sentence.strip()
                if not cleaned:
                    continue
                if _utf8_size(cleaned) <= budget_bytes:
                    chunks.append(cleaned)
                else:
                    clipped = _truncate_utf8(cleaned, budget_bytes)
                    if clipped:
                        chunks.append(clipped)
    return chunks


def _query_tokens(query: str) -> set[str]:
    return {
        tok
        for tok in _TOKEN_RE.findall(query.casefold())
        if len(tok) > 1 and tok not in _STOP_WORDS
    }


def _score_chunk(chunk: str, q_tokens: set[str]) -> int:
    score = 0
    if q_tokens:
        chunk_tokens = set(_TOKEN_RE.findall(chunk.casefold()))
        score += 10 * len(q_tokens & chunk_tokens)
    score += 2 * len(_SIGNAL_RE.findall(chunk))
    return score


def _excerpt_for_budget(content: str, budget_bytes: int, query: str = "") -> str:
    if budget_bytes <= 0:
        return ""
    if _utf8_size(content) <= budget_bytes:
        return content
    chunks = _split_verbatim_chunks(content, budget_bytes)
    if not chunks:
        return _truncate_utf8(content.strip(), budget_bytes)

    q_tokens = _query_tokens(query)
    scored = [(_score_chunk(chunk, q_tokens), idx, chunk) for idx, chunk in enumerate(chunks)]
    # Highest score first; ties keep original document order so opening context is retained.
    scored.sort(key=lambda item: (-item[0], item[1]))

    chosen: list[tuple[int, str]] = []
    used_bytes = 0
    for _score, idx, chunk in scored:
        chunk_bytes = _utf8_size(chunk)
        separator_bytes = 1 if chosen else 0
        if used_bytes + separator_bytes + chunk_bytes > budget_bytes:
            continue
        chosen.append((idx, chunk))
        used_bytes += separator_bytes + chunk_bytes
        if used_bytes >= budget_bytes:
            break

    if not chosen:
        return _truncate_utf8(chunks[0], budget_bytes)
    chosen.sort(key=lambda item: item[0])
    return "\n".join(chunk for _idx, chunk in chosen)


def original_history(
    history: list[Interaction],
    document_ids: tuple[str, ...] = (),
    query: str = "",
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
    remaining_bytes = MAX_CONTEXT_BYTES
    selected = []
    for record in prioritized.values():
        size = _utf8_size(record.content)
        if size > remaining_bytes:
            if remaining_bytes < MIN_EXCERPT_BYTES and selected:
                continue
            excerpt = _excerpt_for_budget(record.content, remaining_bytes, query=query)
            if not excerpt:
                continue
            remaining_bytes -= _utf8_size(excerpt)
            selected.append(record.model_copy(update={"content": excerpt}))
        else:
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
            return original_history(history, query=query)
        try:
            bank_id = await run_in_threadpool(database.get_memory_bank, deal_id)
            if bank_id is None:
                return original_history(history, query=query)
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
            return original_history(history, query=query)
        return original_history(history, document_ids, query=query)


def get_memory(request: Request) -> MemoryService:
    return request.app.state.memory
