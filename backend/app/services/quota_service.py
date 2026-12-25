from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from math import ceil
from typing import Literal
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from ..config import Settings
from ..database import WorkspaceDatabase


QuotaBucket = Literal["ask", "auto_brief", "manual_brief"]

BUCKET_COLUMNS: dict[QuotaBucket, str] = {
    "ask": "ask_count",
    "auto_brief": "auto_brief_count",
    "manual_brief": "manual_brief_count",
}

BUCKET_LABELS: dict[QuotaBucket, str] = {
    "ask": "Ask DealMind",
    "auto_brief": "automatic Brief",
    "manual_brief": "manual Brief",
}


@dataclass(frozen=True)
class QuotaLimits:
    ask: int = 30
    auto_brief: int = 15
    manual_brief: int = 10

    @classmethod
    def from_settings(cls, settings: Settings) -> "QuotaLimits":
        return cls(
            ask=settings.ai_daily_ask_limit,
            auto_brief=settings.ai_daily_auto_brief_limit,
            manual_brief=settings.ai_daily_manual_brief_limit,
        )

    def for_bucket(self, bucket: QuotaBucket) -> int:
        return getattr(self, bucket)


class AIQuotaExceeded(Exception):
    def __init__(
        self,
        bucket: QuotaBucket,
        limit: int,
        used: int,
        resets_at: str,
        retry_after: int,
    ):
        self.bucket = bucket
        self.limit = limit
        self.used = used
        self.resets_at = resets_at
        self.retry_after = max(1, int(retry_after))
        label = BUCKET_LABELS.get(bucket, bucket)
        super().__init__(
            f"Daily {label} limit ({self.limit}) reached. Resets at {self.resets_at}."
        )


def _normalize_utc(now: datetime | None) -> datetime:
    if now is None:
        return datetime.now(UTC)
    if now.tzinfo is None:
        return now.replace(tzinfo=UTC)
    return now.astimezone(UTC)


def utc_reset_window(now: datetime | None = None, *, usage_date: date | None = None) -> tuple[date, str, int]:
    current = _normalize_utc(now)
    target_date = usage_date or current.date()
    next_midnight = datetime(target_date.year, target_date.month, target_date.day, tzinfo=UTC) + timedelta(days=1)
    resets_at = next_midnight.isoformat().replace("+00:00", "Z")
    retry_after = max(1, ceil((next_midnight - current).total_seconds()))
    return target_date, resets_at, retry_after


def _upsert_nothing(dialect_name: str, table, values: dict):
    if dialect_name == "postgresql":
        return pg_insert(table).values(**values).on_conflict_do_nothing(
            index_elements=["workspace_id", "user_id", "usage_date"]
        )
    if dialect_name == "sqlite":
        return sqlite_insert(table).values(**values).on_conflict_do_nothing(
            index_elements=["workspace_id", "user_id", "usage_date"]
        )
    raise ValueError(f"Unsupported database dialect for AI quotas: {dialect_name}")


def consume_quota(
    database: WorkspaceDatabase,
    user_id: UUID,
    bucket: QuotaBucket,
    limit: int,
    now: datetime | None = None,
) -> int:
    if bucket not in BUCKET_COLUMNS:
        raise ValueError(f"Unknown AI quota bucket: {bucket}")
    if limit < 1:
        raise ValueError("AI quota limit must be at least 1")

    current = _normalize_utc(now)
    usage_date, resets_at, retry_after = utc_reset_window(current)
    column_name = BUCKET_COLUMNS[bucket]
    table = database.ai_usage
    column = table.c[column_name]

    with database.engine.begin() as connection:
        connection.execute(
            _upsert_nothing(
                database.engine.dialect.name,
                table,
                {
                    "workspace_id": database.workspace_id,
                    "user_id": user_id,
                    "usage_date": usage_date,
                    "ask_count": 0,
                    "auto_brief_count": 0,
                    "manual_brief_count": 0,
                    "updated_at": current,
                },
            )
        )
        updated = connection.execute(
            update(table)
            .where(
                table.c.workspace_id == database.workspace_id,
                table.c.user_id == user_id,
                table.c.usage_date == usage_date,
                column < limit,
            )
            .values({column_name: column + 1, "updated_at": current})
            .returning(column)
        ).scalar_one_or_none()
        if updated is not None:
            return int(updated)

        used = connection.scalar(
            select(column).where(
                table.c.workspace_id == database.workspace_id,
                table.c.user_id == user_id,
                table.c.usage_date == usage_date,
            )
        )
    raise AIQuotaExceeded(
        bucket=bucket,
        limit=limit,
        used=int(used or 0),
        resets_at=resets_at,
        retry_after=retry_after,
    )


def get_usage(
    database: WorkspaceDatabase,
    user_id: UUID,
    today: date | None = None,
    *,
    limits: QuotaLimits | None = None,
    now: datetime | None = None,
) -> dict:
    resolved_limits = limits or QuotaLimits()
    usage_date, resets_at, _ = utc_reset_window(now, usage_date=today)
    table = database.ai_usage
    with database.engine.connect() as connection:
        row = connection.execute(
            select(
                table.c.ask_count,
                table.c.auto_brief_count,
                table.c.manual_brief_count,
            ).where(
                table.c.workspace_id == database.workspace_id,
                table.c.user_id == user_id,
                table.c.usage_date == usage_date,
            )
        ).mappings().one_or_none()

    ask_count = int(row["ask_count"]) if row else 0
    auto_brief_count = int(row["auto_brief_count"]) if row else 0
    manual_brief_count = int(row["manual_brief_count"]) if row else 0
    return {
        "usage_date": usage_date.isoformat(),
        "resets_at": resets_at,
        "ask_count": ask_count,
        "auto_brief_count": auto_brief_count,
        "manual_brief_count": manual_brief_count,
        "limits": {
            "ask": resolved_limits.ask,
            "auto_brief": resolved_limits.auto_brief,
            "manual_brief": resolved_limits.manual_brief,
        },
        "remaining": {
            "ask": max(0, resolved_limits.ask - ask_count),
            "auto_brief": max(0, resolved_limits.auto_brief - auto_brief_count),
            "manual_brief": max(0, resolved_limits.manual_brief - manual_brief_count),
        },
    }
