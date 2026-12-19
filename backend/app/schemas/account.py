from uuid import UUID

from pydantic import BaseModel


class Account(BaseModel):
    id: UUID
    workspace_id: UUID
    workspace_name: str
    email: str
    full_name: str
    role: str
