from fastapi import APIRouter

from ..schemas.nudge import NudgesResponse
from ..services.nudge_service import build_nudges
from .deals import DatabaseDependency


router = APIRouter(tags=["nudges"])


@router.get("/nudges")
def get_nudges(database: DatabaseDependency) -> NudgesResponse:
    return build_nudges(database)
