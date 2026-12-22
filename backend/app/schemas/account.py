from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError, available_timezones

from pydantic import BaseModel, ConfigDict, field_validator


UserRole = Literal["owner", "manager", "rep"]


def validate_iana_timezone(value: str) -> str:
    tz = value.strip()
    if not tz or len(tz) > 64:
        raise ValueError("Timezone must be a valid IANA timezone name")
    available = available_timezones()
    if available:
        if tz not in available:
            raise ValueError(f"Unknown IANA timezone: {tz}")
        return tz
    try:
        ZoneInfo(tz)
    except ZoneInfoNotFoundError as exc:
        raise ValueError(f"Unknown IANA timezone: {tz}") from exc
    return tz


class WorkspaceTimezoneUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    timezone: str

    _check_timezone = field_validator("timezone")(validate_iana_timezone)


class Account(BaseModel):
    id: UUID
    workspace_id: UUID
    workspace_name: str
    workspace_timezone: str = "UTC"
    email: str
    full_name: str
    role: UserRole
