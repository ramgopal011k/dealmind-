from pathlib import Path

from pydantic import HttpUrl, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env", env_ignore_empty=True, extra="ignore"
    )

    cors_origins: str = (
        "http://localhost:3000,http://127.0.0.1:3000,"
        "http://localhost:5173,http://127.0.0.1:5173"
    )
    supabase_db_url: SecretStr | None = None
    supabase_url: HttpUrl | None = None
    sqlite_path: Path = Path("dealmind.sqlite3")
    groq_api_key: SecretStr | None = None
    groq_model: str = "openai/gpt-oss-20b"
    hindsight_api_url: HttpUrl = HttpUrl("https://api.hindsight.ai")
    hindsight_api_key: SecretStr | None = None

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
