from fastapi import APIRouter

from ..schemas.portfolio import Dashboard, Intelligence
from ..services.portfolio_service import build_dashboard, build_intelligence
from .deals import DatabaseDependency


router = APIRouter(tags=["dashboard"])


@router.get("/dashboard")
def dashboard(database: DatabaseDependency) -> Dashboard:
    return build_dashboard(database)


@router.get("/intelligence")
def intelligence(database: DatabaseDependency) -> Intelligence:
    return build_intelligence(database)
