from email.parser import BytesParser
from email.policy import default as default_email_policy
import json
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from starlette.concurrency import run_in_threadpool

from ..schemas.diff import WhatChangedDiff
from ..schemas.interaction import Interaction
from ..services.brief_service import generate_and_save_brief, mark_brief_stale
from ..services.commitment_service import persist_interaction_commitments
from ..services.diff_service import compute_what_changed
from ..services.memory_service import MemoryService, get_memory
from ..services.signal_service import persist_interaction_signals
from ..services.transcript_service import (
    EmptyTranscriptError,
    MAX_TRANSCRIPT_BYTES,
    TranscriptTooLargeError,
    UnsupportedTranscriptFormatError,
    parse_transcript,
    validate_transcript_extension,
    validate_transcript_size,
)
from .ai import AccountIdDependency, LLMDependency, QuotaLimitsDependency
from .deals import DatabaseDependency, RequestedDeal


router = APIRouter(prefix="/deals/{deal_id}", tags=["transcripts"])
ALLOWED_TYPES = {"call", "meeting"}
_MULTIPART_OVERHEAD_BYTES = 64 * 1024


def _parse_multipart_upload(content_type: str, body: bytes) -> tuple[str | None, bytes, str, str]:
    try:
        header = f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("latin-1")
    except UnicodeEncodeError as exc:
        raise HTTPException(status_code=422, detail="Invalid Content-Type header") from exc
    message = BytesParser(policy=default_email_policy).parsebytes(header + body)
    if not message.is_multipart():
        raise HTTPException(status_code=422, detail="Malformed multipart upload")

    filename: str | None = None
    file_bytes: bytes | None = None
    interaction_type = "call"
    title = ""
    for part in message.iter_parts():
        name = part.get_param("name", header="content-disposition")
        payload = part.get_payload(decode=True) or b""
        if name == "file":
            filename = part.get_filename()
            file_bytes = payload
        elif name in {"interaction_type", "type"}:
            raw_type = payload.decode("utf-8", errors="ignore").strip().lower()
            if raw_type in ALLOWED_TYPES:
                interaction_type = raw_type
        elif name == "title":
            title = payload.decode("utf-8", errors="ignore").strip()[:200]
    if file_bytes is None:
        raise HTTPException(status_code=422, detail="Transcript file is required")
    return filename, file_bytes, interaction_type, title


@router.get("/diff")
def get_deal_diff(deal: RequestedDeal, database: DatabaseDependency) -> WhatChangedDiff:
    return compute_what_changed(database, deal.id)


@router.post("/transcripts", status_code=201)
async def upload_transcript(
    request: Request,
    deal: RequestedDeal,
    database: DatabaseDependency,
    memory: Annotated[MemoryService, Depends(get_memory)],
    background_tasks: BackgroundTasks,
    llm: LLMDependency,
    user_id: AccountIdDependency,
    quota_limits: QuotaLimitsDependency,
) -> Interaction:
    content_type = (request.headers.get("content-type") or "").lower()
    filename: str | None = None
    title = ""
    interaction_type = "call"
    raw_text = ""

    if "multipart/form-data" in content_type:
        max_body = MAX_TRANSCRIPT_BYTES + _MULTIPART_OVERHEAD_BYTES
        chunks: list[bytes] = []
        total = 0
        async for chunk in request.stream():
            total += len(chunk)
            if total > max_body:
                raise HTTPException(
                    status_code=413,
                    detail=(
                        f"Transcript exceeds maximum size of {MAX_TRANSCRIPT_BYTES // 1024} KB "
                        f"({MAX_TRANSCRIPT_BYTES} bytes)."
                    ),
                )
            chunks.append(chunk)
        filename, raw_bytes, interaction_type, title = _parse_multipart_upload(
            request.headers.get("content-type") or content_type, b"".join(chunks)
        )
        try:
            validate_transcript_extension(filename)
        except UnsupportedTranscriptFormatError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        try:
            validate_transcript_size(raw_bytes)
        except TranscriptTooLargeError as exc:
            raise HTTPException(status_code=413, detail=str(exc)) from exc
        try:
            raw_text = raw_bytes.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise HTTPException(status_code=422, detail="Transcript must be valid UTF-8 text") from exc
    else:
        max_body = MAX_TRANSCRIPT_BYTES + _MULTIPART_OVERHEAD_BYTES
        chunks: list[bytes] = []
        total = 0
        async for chunk in request.stream():
            total += len(chunk)
            if total > max_body:
                raise HTTPException(
                    status_code=413,
                    detail=(
                        f"Transcript exceeds maximum size of {MAX_TRANSCRIPT_BYTES // 1024} KB "
                        f"({MAX_TRANSCRIPT_BYTES} bytes)."
                    ),
                )
            chunks.append(chunk)
        try:
            payload = json.loads(b"".join(chunks).decode("utf-8"))
        except Exception as exc:
            raise HTTPException(status_code=422, detail="Invalid JSON request body") from exc
        if not isinstance(payload, dict):
            raise HTTPException(status_code=422, detail="JSON body must be an object")
        filename = payload.get("filename")
        raw_text = str(payload.get("content") or "")
        raw_type = str(payload.get("interaction_type") or payload.get("type") or "call").strip().lower()
        if raw_type in ALLOWED_TYPES:
            interaction_type = raw_type
        title = str(payload.get("title") or "").strip()[:200]

    try:
        parsed_content = parse_transcript(raw_text, filename=filename)
    except TranscriptTooLargeError as exc:
        raise HTTPException(status_code=413, detail=str(exc)) from exc
    except (UnsupportedTranscriptFormatError, EmptyTranscriptError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    if not title:
        first_line = parsed_content.splitlines()[0].strip()
        title = first_line[:64] + ("…" if len(first_line) > 64 else "")

    record = await run_in_threadpool(
        database.create_transcript_interaction,
        deal.id,
        interaction_type=interaction_type,
        title=title,
        content=parsed_content,
        memory_sync_status=memory.initial_status,
    )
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
