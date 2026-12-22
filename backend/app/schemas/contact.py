from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .deal import utc_timestamp


def normalize_text(value: str | None) -> str | None:
    if value is None:
        return None
    collapsed = " ".join(value.strip().split())
    return collapsed.casefold() if collapsed else None


def normalize_email(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip().casefold()
    return cleaned or None


class ContactCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    name: str = Field(min_length=1, max_length=200)
    email: str | None = Field(default=None, max_length=320)
    company_name: str | None = Field(default=None, max_length=200)
    title: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=80)

    @field_validator("email")
    @classmethod
    def clean_email(cls, value: str | None) -> str | None:
        return normalize_email(value)


class ContactUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=200)
    email: str | None = Field(default=None, max_length=320)
    company_name: str | None = Field(default=None, max_length=200)
    title: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=80)

    @field_validator("email")
    @classmethod
    def clean_email(cls, value: str | None) -> str | None:
        return normalize_email(value)

    @model_validator(mode="after")
    def reject_null_name(self) -> "ContactUpdate":
        if "name" in self.model_fields_set and self.name is None:
            raise ValueError("name cannot be null")
        return self


class DealContactLink(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    contact_id: UUID | None = None
    name: str | None = Field(default=None, min_length=1, max_length=200)
    email: str | None = Field(default=None, max_length=320)
    company_name: str | None = Field(default=None, max_length=200)
    title: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=80)
    role: str | None = Field(default=None, max_length=120)

    @field_validator("email")
    @classmethod
    def clean_email(cls, value: str | None) -> str | None:
        return normalize_email(value)

    @model_validator(mode="after")
    def require_contact_id_or_name(self) -> "DealContactLink":
        if self.contact_id is None and not self.name:
            raise ValueError("Provide either contact_id or name")
        return self


class Contact(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: UUID
    name: str
    email: str | None = None
    company_name: str | None = None
    title: str | None = None
    phone: str | None = None
    created_at: datetime
    updated_at: datetime

    _normalize_created = field_validator("created_at")(utc_timestamp)
    _normalize_updated = field_validator("updated_at")(utc_timestamp)


class DealContact(Contact):
    role: str | None = None
    linked_at: datetime

    _normalize_linked = field_validator("linked_at")(utc_timestamp)
