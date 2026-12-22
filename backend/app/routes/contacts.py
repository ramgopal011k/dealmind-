from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Response

from ..database import DuplicateContactEmailError
from ..schemas.contact import Contact, ContactCreate, ContactUpdate, DealContact, DealContactLink
from .deals import DatabaseDependency, RequestedDeal


router = APIRouter(tags=["contacts"])


@router.get("/contacts")
def list_contacts(
    database: DatabaseDependency,
    search: Annotated[str, Query(max_length=200)] = "",
    company_name: Annotated[str | None, Query(max_length=200)] = None,
) -> list[Contact]:
    return database.list_contacts(search=search, company_name=company_name)


@router.post("/contacts", status_code=201)
def create_contact(payload: ContactCreate, database: DatabaseDependency) -> Contact:
    return database.find_or_create_contact(payload)


@router.patch("/contacts/{contact_id}")
def update_contact(
    contact_id: UUID,
    changes: ContactUpdate,
    database: DatabaseDependency,
) -> Contact:
    try:
        updated = database.update_contact(contact_id, changes)
    except DuplicateContactEmailError as exc:
        raise HTTPException(
            status_code=409,
            detail="Another contact in this workspace already uses this email",
        ) from exc
    if updated is None:
        raise HTTPException(status_code=404, detail="Contact not found")
    return updated


@router.get("/deals/{deal_id}/contacts")
def list_deal_contacts(deal: RequestedDeal, database: DatabaseDependency) -> list[DealContact]:
    return database.list_deal_contacts(deal.id)


@router.post("/deals/{deal_id}/contacts", status_code=201)
def link_deal_contact(
    deal: RequestedDeal,
    payload: DealContactLink,
    database: DatabaseDependency,
) -> DealContact:
    linked = database.link_contact_to_deal(deal, payload)
    if linked is None:
        raise HTTPException(status_code=404, detail="Contact not found")
    return linked


@router.delete("/deals/{deal_id}/contacts/{contact_id}", status_code=204)
def unlink_deal_contact(
    deal: RequestedDeal,
    contact_id: UUID,
    database: DatabaseDependency,
) -> Response:
    removed = database.unlink_contact_from_deal(deal.id, contact_id)
    if not removed:
        raise HTTPException(status_code=404, detail="Contact link not found")
    return Response(status_code=204)
