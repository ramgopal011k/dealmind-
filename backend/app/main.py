import logging
from contextlib import asynccontextmanager
from math import ceil

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from .auth import AccountDependency, TokenVerifier
from .config import Settings
from .database import Database
from .routes import ai, contacts, dashboard, deals, interactions, nudges, transcripts
from .schemas.account import Account, WorkspaceTimezoneUpdate
from .services.llm_service import AIRateLimited, AIUnavailable, InvalidAIResponse, LLMService
from .services.memory_service import MemoryService
from .services.quota_service import AIQuotaExceeded, QuotaLimits


logger = logging.getLogger(__name__)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        database = Database(settings)
        try:
            app.state.database = database
            app.state.allow_self_signup = settings.allow_self_signup
            app.state.quota_limits = QuotaLimits.from_settings(settings)
            app.state.token_verifier = (
                TokenVerifier(str(settings.supabase_url)) if settings.supabase_url else None
            )
            app.state.llm = LLMService(settings)
            try:
                app.state.memory = MemoryService(settings)
                try:
                    yield
                finally:
                    await app.state.memory.close()
            finally:
                app.state.llm.close()
        finally:
            database.engine.dispose()

    api = FastAPI(title="DealMind API", lifespan=lifespan)
    api.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type", "X-Workspace-Timezone"],
    )
    api.include_router(deals.router, prefix="/api")
    api.include_router(contacts.router, prefix="/api")
    api.include_router(interactions.router, prefix="/api")
    api.include_router(transcripts.router, prefix="/api")
    api.include_router(ai.router, prefix="/api")
    api.include_router(dashboard.router, prefix="/api")
    api.include_router(nudges.router, prefix="/api")

    @api.middleware("http")
    async def prevent_private_cache(request: Request, call_next):
        response = await call_next(request)
        if request.url.path.startswith("/api/") and request.url.path != "/api/health":
            response.headers["Cache-Control"] = "private, no-store"
        return response

    @api.get("/api/auth/config", tags=["account"])
    def auth_config() -> dict[str, bool]:
        return {"self_signup": settings.allow_self_signup}

    @api.get("/api/me", tags=["account"])
    def me(account: AccountDependency) -> Account:
        return account

    @api.patch("/api/workspace/timezone", tags=["account"])
    def update_workspace_timezone(
        payload: WorkspaceTimezoneUpdate,
        account: AccountDependency,
        request: Request,
    ) -> Account:
        if account.role not in {"owner", "manager"}:
            raise HTTPException(
                status_code=403,
                detail="Only workspace owners and managers can update workspace timezone",
            )
        request.app.state.database.update_workspace_timezone(
            account.workspace_id, payload.timezone
        )
        return account.model_copy(update={"workspace_timezone": payload.timezone})

    @api.get("/api/health", tags=["health"])
    def health() -> dict[str, str]:
        return {"status": "ok", "service": "DealMind API"}

    @api.exception_handler(SQLAlchemyError)
    async def database_error(_request: Request, error: SQLAlchemyError) -> JSONResponse:
        logger.error("Database request failed (%s)", type(error).__name__)
        return JSONResponse(status_code=503, content={"detail": "Database unavailable"})

    @api.exception_handler(AIUnavailable)
    async def ai_unavailable(_request: Request, error: AIUnavailable) -> JSONResponse:
        return JSONResponse(status_code=503, content={"detail": str(error)})

    @api.exception_handler(AIRateLimited)
    async def ai_rate_limited(_request: Request, error: AIRateLimited) -> JSONResponse:
        headers = {}
        if error.retry_after is not None:
            headers["Retry-After"] = str(ceil(error.retry_after))
        return JSONResponse(status_code=429, content={"detail": str(error)}, headers=headers)

    @api.exception_handler(AIQuotaExceeded)
    async def ai_quota_exceeded(_request: Request, error: AIQuotaExceeded) -> JSONResponse:
        return JSONResponse(
            status_code=429,
            content={
                "detail": str(error),
                "bucket": error.bucket,
                "limit": error.limit,
                "resets_at": error.resets_at,
            },
            headers={"Retry-After": str(error.retry_after)},
        )

    @api.exception_handler(InvalidAIResponse)
    async def invalid_ai_response(_request: Request, error: InvalidAIResponse) -> JSONResponse:
        return JSONResponse(
            status_code=502, content={"detail": str(error) or "AI returned invalid evidence"}
        )

    return api


app = create_app()
