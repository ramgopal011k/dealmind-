import re
from pathlib import Path

from pydantic import Field, HttpUrl, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_DIR = Path(__file__).resolve().parent.parent
SCHEMA_NAME_RE = re.compile(r"^[a-z_][a-z0-9_]{0,62}$")
RESERVED_SCHEMAS = {
    "auth",
    "extensions",
    "graphql",
    "graphql_public",
    "information_schema",
    "realtime",
    "storage",
    "vault",
}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env", env_ignore_empty=True, extra="ignore"
    )

    cors_origins: str = (
        "http://localhost:3000,http://127.0.0.1:3000,"
        "http://localhost:5173,http://127.0.0.1:5173"
    )
    supabase_db_url: SecretStr | None = None
    supabase_db_schema: str = "dealmind"
    supabase_url: HttpUrl | None = None
    allow_self_signup: bool = False
    sqlite_path: Path = Path("dealmind.sqlite3")
    llm_base_url: HttpUrl | None = None
    llm_api_key: SecretStr | None = None
    llm_model: str | None = None
    llm_timeout_seconds: float = Field(default=120.0, gt=0)
    llm_reasoning_effort: str | None = None
    groq_api_key: SecretStr | None = None
    groq_model: str = "openai/gpt-oss-20b"
    hindsight_api_url: HttpUrl = HttpUrl("https://api.hindsight.ai")
    hindsight_api_key: SecretStr | None = None
    ai_daily_ask_limit: int = Field(default=30, ge=1)
    ai_daily_auto_brief_limit: int = Field(default=15, ge=1)
    ai_daily_manual_brief_limit: int = Field(default=10, ge=1)

    @field_validator("supabase_db_schema")
    @classmethod
    def validate_db_schema(cls, value: str) -> str:
        schema = value.strip()
        if (
            not SCHEMA_NAME_RE.match(schema)
            or schema.startswith("pg_")
            or schema in RESERVED_SCHEMAS
        ):
            raise ValueError(
                "SUPABASE_DB_SCHEMA must be a safe, non-system lowercase PostgreSQL identifier"
            )
        return schema

    @field_validator("supabase_url")
    @classmethod
    def validate_auth_origin(cls, value: HttpUrl | None) -> HttpUrl | None:
        if value and (
            value.path not in (None, "/") or value.username or value.password or value.query or value.fragment
            or (value.scheme != "https" and value.host not in {"localhost", "127.0.0.1"})
        ):
            raise ValueError("Use the Supabase project's HTTPS origin without a path")
        return value

    @property
    def allowed_origins(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]
