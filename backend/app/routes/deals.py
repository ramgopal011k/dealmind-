from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query

from ..database import WorkspaceDatabase, get_database
from ..schemas.deal import Deal, DealCreate
from ..schemas.portfolio import DealDetail, DealSummary, Signal
from ..services.portfolio_service import assess_deal, load_portfolio


router = APIRouter(prefix="/deals", tags=["deals"])
DatabaseDependency = Annotated[WorkspaceDatabase, Depends(get_database)]


def require_deal(deal_id: UUID, database: DatabaseDependency) -> Deal:
    deal = database.get_deal(deal_id)
    if deal is None:
        raise HTTPException(status_code=404, detail="Deal not found")
    return deal


RequestedDeal = Annotated[Deal, Depends(require_deal)]


@router.get("")
def list_deals(
    database: DatabaseDependency, search: Annotated[str, Query(max_length=200)] = ""
) -> list[DealSummary]:
    deals, _ = load_portfolio(database, datetime.now(UTC), search.strip().casefold())
    return deals


@router.post("", status_code=201)
def create_deal(deal: DealCreate, database: DatabaseDependency) -> DealSummary:
    created = database.create_deal(deal)
    if created is None:
        raise HTTPException(status_code=422, detail="Deal owner must belong to this workspace")
    return assess_deal(created, [], datetime.now(UTC))


@router.get("/{deal_id}")
def get_deal(deal: RequestedDeal, database: DatabaseDependency) -> DealDetail:
    return assess_deal(deal, database.list_interactions(deal.id), datetime.now(UTC))


@router.get("/{deal_id}/risks")
def get_deal_risks(deal: RequestedDeal, database: DatabaseDependency) -> list[Signal]:
    return get_deal(deal, database).risks
