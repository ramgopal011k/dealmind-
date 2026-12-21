from typing import Literal
from uuid import UUID

from pydantic import BaseModel


UserRole = Literal["owner", "manager", "rep"]


class Account(BaseModel):
    id: UUID
    workspace_id: UUID
    workspace_name: str
    email: str
    full_name: str
    role: UserRole
