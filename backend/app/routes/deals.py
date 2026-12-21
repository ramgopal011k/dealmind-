from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query

from ..database import InvalidOwnerError, WorkspaceDatabase, get_database
from ..schemas.deal import Deal, DealCreate, DealUpdate
from ..schemas.portfolio import DealDetail, DealSummary, Signal
from ..schemas.signal import ConcernRecord, ConcernUpdate, ObjectionRecord, ObjectionUpdate
from ..services.portfolio_service import assess_deal, load_portfolio


router = APIRouter(prefix="/deals", tags=["deals"])
DatabaseDependency = Annotated[WorkspaceDatabase, Depends(get_database)]


def require_deal(deal_id: UUID, database: DatabaseDependency) -> Deal:
    deal = database.get_deal(deal_id)
    if deal is None:
        raise HTTPException(status_code=404, detail="Deal not found")
    return deal


RequestedDeal = Annotated[Deal, Depends(require_deal)]


def _deal_detail(deal: Deal, database: WorkspaceDatabase) -> DealDetail:
    return assess_deal(
        deal,
        database.list_interactions(deal.id),
        datetime.now(UTC),
        persisted_concerns=database.list_concerns(deal.id),
        persisted_objections=database.list_objections(deal.id),
    )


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
    return assess_deal(created, [], datetime.now(UTC), persisted_concerns=[], persisted_objections=[])


@router.get("/{deal_id}")
def get_deal(deal: RequestedDeal, database: DatabaseDependency) -> DealDetail:
    return _deal_detail(deal, database)


@router.patch("/{deal_id}")
def update_deal(
    deal: RequestedDeal, changes: DealUpdate, database: DatabaseDependency
) -> DealDetail:
    try:
        updated = database.update_deal(deal.id, changes)
    except InvalidOwnerError as exc:
        raise HTTPException(status_code=422, detail="Deal owner must belong to this workspace") from exc
    if updated is None:
        raise HTTPException(status_code=404, detail="Deal not found")
    return _deal_detail(updated, database)


@router.patch("/{deal_id}/concerns/{concern_id}")
def update_concern(
    deal: RequestedDeal,
    concern_id: UUID,
    changes: ConcernUpdate,
    database: DatabaseDependency,
) -> ConcernRecord:
    try:
        updated = database.update_concern(deal.id, concern_id, changes)
    except InvalidOwnerError as exc:
        raise HTTPException(status_code=422, detail="Owner must belong to this workspace") from exc
    if updated is None:
        raise HTTPException(status_code=404, detail="Concern not found")
    return updated


@router.patch("/{deal_id}/objections/{objection_id}")
def update_objection(
    deal: RequestedDeal,
    objection_id: UUID,
    changes: ObjectionUpdate,
    database: DatabaseDependency,
) -> ObjectionRecord:
    try:
        updated = database.update_objection(deal.id, objection_id, changes)
    except InvalidOwnerError as exc:
        raise HTTPException(status_code=422, detail="Owner must belong to this workspace") from exc
    if updated is None:
        raise HTTPException(status_code=404, detail="Objection not found")
    return updated


@router.get("/{deal_id}/risks")
def get_deal_risks(deal: RequestedDeal, database: DatabaseDependency) -> list[Signal]:
    return get_deal(deal, database).risks
