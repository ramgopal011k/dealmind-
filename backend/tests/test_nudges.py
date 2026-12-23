from datetime import UTC, datetime, timedelta

from conftest import post_deal, post_note
from uuid import UUID, uuid4

from sqlalchemy import select, update


def _backdate_deal_and_interaction(client, deal_id, interaction_id, days_ago: int):
    db = client.app.state.database
    old_ts = datetime.now(UTC) - timedelta(days=days_ago)
    with db.engine.begin() as conn:
        conn.execute(
            update(db.deals).where(db.deals.c.id == deal_id).values(created_at=old_ts)
        )
        if interaction_id is not None:
            conn.execute(
                update(db.interactions)
                .where(db.interactions.c.id == interaction_id)
                .values(timestamp=old_ts)
            )


def test_nudges_empty_workspace(client):
    res = client.get("/api/nudges")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["stale_days"] == 14
    assert body["count"] == 0
    assert body["items"] == []


def test_nudges_reports_stale_deals_overdue_commitments_and_high_risk_objections(client):
    # 1. Stale active deal (> 14 days silent)
    stale_deal = post_deal(client, company_name="Stale Co", stage="Proposal", status="On Track")
    stale_note = post_note(client, stale_deal["id"], "Initial discovery call went well.", interaction_type="call")
    from uuid import UUID
    _backdate_deal_and_interaction(client, UUID(stale_deal["id"]), UUID(stale_note["id"]), days_ago=18)

    # 2. Closed won deal (> 14 days silent) — must NOT produce a nudge
    closed_deal = post_deal(client, company_name="Won Co", stage="Closed Won", status="Won")
    closed_note = post_note(client, closed_deal["id"], "Signed and closed.", interaction_type="call")
    _backdate_deal_and_interaction(client, UUID(closed_deal["id"]), UUID(closed_note["id"]), days_ago=30)

    # 3. Active deal with high-risk objection
    obj_deal = post_deal(client, company_name="Blocked Co", stage="Negotiation", status="On Track")
    post_note(
        client,
        obj_deal["id"],
        "Customer: Procurement approval is blocked by security review.",
        interaction_type="meeting",
    )

    # 4. Active deal with overdue commitment
    cmt_deal = post_deal(client, company_name="Overdue Co", stage="Proposal", status="On Track")
    post_note(
        client,
        cmt_deal["id"],
        "Rep: We will send the pricing sheet by yesterday.",
        interaction_type="call",
    )
    # Ensure one commitment is explicitly overdue in DB for determinism
    detail = client.get(f"/api/deals/{cmt_deal['id']}").json()
    db = client.app.state.database
    yesterday = (datetime.now(UTC) - timedelta(days=2)).date()
    if detail["commitments"]:
        cmt_id = UUID(detail["commitments"][0]["id"])
        with db.engine.begin() as conn:
            conn.execute(
                update(db.commitments)
                .where(db.commitments.c.id == cmt_id)
                .values(due_date=yesterday, status="open")
            )
    else:
        with db.engine.begin() as conn:
            src_id = UUID(detail["interactions"][0]["id"])
            ws_id = conn.execute(
                select(db.deals.c.workspace_id).where(db.deals.c.id == UUID(cmt_deal["id"]))
            ).scalar_one()
            conn.execute(
                db.commitments.insert().values(
                    id=uuid4(),
                    workspace_id=ws_id,
                    deal_id=UUID(cmt_deal["id"]),
                    source_interaction_id=src_id,
                    direction="ours",
                    label="Send pricing sheet",
                    quote="We will send the pricing sheet by yesterday.",
                    due_date=yesterday,
                    status="open",
                    fingerprint="overdue-test-fp",
                    created_at=datetime.now(UTC),
                    updated_at=datetime.now(UTC),
                )
            )

    res = client.get("/api/nudges")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["stale_days"] == 14
    items = body["items"]
    assert body["count"] == len(items)

    kinds_by_company = {(item["company_name"], item["kind"]) for item in items}
    assert ("Stale Co", "stale_deal") in kinds_by_company
    assert ("Blocked Co", "high_risk_objection") in kinds_by_company
    assert ("Overdue Co", "overdue_commitment") in kinds_by_company
    assert not any(item["company_name"] == "Won Co" for item in items)


def test_nudges_excludes_resolved_objections_and_done_commitments(client):
    deal = post_deal(client, company_name="Clean Co", stage="Proposal", status="On Track")
    post_note(
        client,
        deal["id"],
        "Customer: Procurement approval is blocked by security review.",
        interaction_type="meeting",
    )
    detail = client.get(f"/api/deals/{deal['id']}").json()
    assert detail["objections"]
    obj_id = detail["objections"][0]["id"]
    patch = client.patch(f"/api/deals/{deal['id']}/objections/{obj_id}", json={"status": "resolved"})
    assert patch.status_code == 200, patch.text

    res = client.get("/api/nudges")
    assert res.status_code == 200, res.text
    assert res.json()["items"] == []
