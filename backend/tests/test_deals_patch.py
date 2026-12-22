from datetime import UTC, datetime
from uuid import UUID, uuid4

from app.database import WorkspaceDatabase
from app.services.signal_service import backfill_workspace_signals
from conftest import TEST_WORKSPACE, add_workspace, post_deal, post_note, workspace_client


def _insert_profile(database, profile_id, workspace_id, email, full_name, role="rep"):
    with database.engine.begin() as connection:
        connection.execute(
            database.profiles.insert().values(
                id=profile_id,
                workspace_id=workspace_id,
                email=email,
                full_name=full_name,
                role=role,
                active=True,
                created_at=datetime.now(UTC),
            )
        )


def test_patch_deal_partial_update_owner_validation_and_isolation(settings):
    other_workspace = uuid4()
    add_workspace(settings, other_workspace, "Other WS")
    own_owner, other_owner = uuid4(), uuid4()

    with workspace_client(settings, other_workspace) as other:
        foreign_deal = post_deal(other, company_name="Foreign Co")

    with workspace_client(settings) as client:
        database = client.app.state.database
        _insert_profile(database, own_owner, TEST_WORKSPACE, "rep@example.invalid", "Asha Rep")
        _insert_profile(database, other_owner, other_workspace, "other@example.invalid", "Other Rep")

        deal = post_deal(
            client,
            company_name="Acme",
            deal_value=100000,
            stage="Discovery",
            status="New",
            industry="SaaS",
            summary="Initial summary",
        )
        deal_id = deal["id"]
        original_updated_at = deal["updated_at"]

        # Partial update updates only supplied fields and bumps updated_at.
        patched = client.patch(
            f"/api/deals/{deal_id}",
            json={
                "company_name": "Acme Updated",
                "deal_value": 250000.50,
                "stage": "Negotiation",
                "status": "On Track",
                "owner_id": str(own_owner),
                "location": "Bengaluru",
                "employees": "250",
                "website": "https://acme.example",
                "health_score": 82,
            },
        )
        assert patched.status_code == 200, patched.text
        body = patched.json()
        assert body["company_name"] == "Acme Updated"
        assert body["deal_value"] == 250000.5
        assert body["stage"] == "Negotiation"
        assert body["status"] == "On Track"
        assert body["recorded_status"] == "On Track"
        assert body["owner_id"] == str(own_owner)
        assert body["owner_name"] == "Asha Rep"
        assert body["industry"] == "SaaS"
        assert body["summary"] == "Initial summary"
        assert body["location"] == "Bengaluru"
        assert body["employees"] == "250"
        assert body["website"] == "https://acme.example"
        assert body["health_score"] == 82
        assert body["updated_at"] >= original_updated_at

        # Can clear nullable fields explicitly with null, while preserving others.
        cleared = client.patch(
            f"/api/deals/{deal_id}",
            json={"owner_id": None, "summary": None, "health_score": None},
        )
        assert cleared.status_code == 200, cleared.text
        assert cleared.json()["owner_id"] is None
        assert cleared.json()["owner_name"] is None
        assert cleared.json()["summary"] is None
        assert cleared.json()["health_score"] is None
        assert cleared.json()["company_name"] == "Acme Updated"

        # Reject foreign owner, unknown owner, invalid enums/bounds, extra fields, and null non-nullable fields.
        assert client.patch(f"/api/deals/{deal_id}", json={"owner_id": str(other_owner)}).status_code == 422
        assert client.patch(f"/api/deals/{deal_id}", json={"owner_id": str(uuid4())}).status_code == 422
        for invalid in (
            {"company_name": "   "},
            {"company_name": None},
            {"deal_value": -10},
            {"deal_value": "0.001"},
            {"deal_value": None},
            {"stage": "Evaluation"},
            {"stage": None},
            {"status": "Open"},
            {"status": None},
            {"health_score": -1},
            {"health_score": 101},
            {"workspace_id": str(other_workspace)},
        ):
            res = client.patch(f"/api/deals/{deal_id}", json=invalid)
            assert res.status_code == 422, f"Expected 422 for {invalid}, got {res.status_code}: {res.text}"

        # Missing or cross-workspace deal returns 404.
        assert client.patch(f"/api/deals/{uuid4()}", json={"stage": "Proposal"}).status_code == 404
        assert client.patch(f"/api/deals/{foreign_deal['id']}", json={"stage": "Proposal"}).status_code == 404


def test_patch_concern_and_objection_lifecycle_and_reextraction_preservation(settings):
    other_workspace = uuid4()
    add_workspace(settings, other_workspace, "Other WS")
    own_owner, other_owner = uuid4(), uuid4()

    with workspace_client(settings, other_workspace) as other:
        foreign_deal = post_deal(other, company_name="Foreign Signals Co")
        post_note(
            other,
            foreign_deal["id"],
            "The buyer raised concerns about compliance review. The security review is blocked.",
        )
        foreign_detail = other.get(f"/api/deals/{foreign_deal['id']}").json()
        foreign_concern_id = foreign_detail["concerns"][0]["id"]
        foreign_objection_id = foreign_detail["objections"][0]["id"]

    with workspace_client(settings) as client:
        database = client.app.state.database
        _insert_profile(database, own_owner, TEST_WORKSPACE, "owner@example.invalid", "Rhea Owner")
        _insert_profile(database, other_owner, other_workspace, "other@example.invalid", "Other Owner")

        deal = post_deal(client, company_name="Signal Co", status="On Track")
        note = post_note(
            client,
            deal["id"],
            "The buyer raised concerns about data residency. The security review is blocked.",
        )
        detail = client.get(f"/api/deals/{deal['id']}").json()
        assert len(detail["concerns"]) >= 1
        assert len(detail["objections"]) == 1

        concern = next(c for c in detail["concerns"] if "data residency" in c["quote"].lower())
        objection = detail["objections"][0]
        assert concern["status"] == "open"
        assert concern["source_interaction_id"] == note["id"]
        assert objection["status"] == "open"
        assert objection["source_interaction_id"] == note["id"]
        assert objection["quote"] == "The security review is blocked"

        # Resolve concern with label, detail, owner, and due_date.
        c_res = client.patch(
            f"/api/deals/{deal['id']}/concerns/{concern['id']}",
            json={
                "status": "resolved",
                "label": "EU data residency confirmed",
                "detail": "Hosting stays inside Mumbai region.",
                "owner_id": str(own_owner),
                "due_date": "2026-12-30",
            },
        )
        assert c_res.status_code == 200, c_res.text
        c_body = c_res.json()
        assert c_body["status"] == "resolved"
        assert c_body["label"] == "EU data residency confirmed"
        assert c_body["detail"] == "Hosting stays inside Mumbai region."
        assert c_body["owner_id"] == str(own_owner)
        assert c_body["owner_name"] == "Rhea Owner"
        assert c_body["due_date"] == "2026-12-30"
        assert c_body["updated_at"] >= concern["raised_at"]

        # Dismiss objection -> drops out of open_objections, risks, and intelligence!
        o_res = client.patch(
            f"/api/deals/{deal['id']}/objections/{objection['id']}",
            json={
                "status": "dismissed",
                "label": "False positive security block",
                "detail": "Internal test mention only.",
                "owner_id": str(own_owner),
                "due_date": "2027-01-05",
            },
        )
        assert o_res.status_code == 200, o_res.text
        o_body = o_res.json()
        assert o_body["status"] == "dismissed"
        assert o_body["label"] == "False positive security block"
        assert o_body["owner_id"] == str(own_owner)
        assert o_body["owner_name"] == "Rhea Owner"
        assert o_body["due_date"] == "2027-01-05"

        after_dismiss = client.get(f"/api/deals/{deal['id']}").json()
        assert after_dismiss["open_objections"] == 0
        assert after_dismiss["status"] == "On Track"
        assert client.get(f"/api/deals/{deal['id']}/risks").json() == []
        intel = client.get("/api/intelligence").json()
        assert all(item["id"] != objection["id"] for item in intel["objections"])
        assert all(item["id"] != concern["id"] for item in intel["concerns"])

        # Resolved concern reopens on newer interaction; dismissed objection stays dismissed.
        followup_note = post_note(
            client,
            deal["id"],
            "Mentioned data residency concerns again. Security review is blocked again.",
        )
        backfill_workspace_signals(WorkspaceDatabase(database, TEST_WORKSPACE))
        after_reextract = client.get(f"/api/deals/{deal['id']}").json()
        reloaded_concern = next(c for c in after_reextract["concerns"] if c["id"] == concern["id"])
        reloaded_objection = next(o for o in after_reextract["objections"] if o["id"] == objection["id"])
        assert reloaded_concern["status"] == "open"
        assert reloaded_concern["source_interaction_id"] == followup_note["id"]
        assert reloaded_objection["status"] == "dismissed"

        # Reopen objection -> returns to open_objections and risks.
        reopen = client.patch(
            f"/api/deals/{deal['id']}/objections/{objection['id']}",
            json={"status": "open"},
        )
        assert reopen.status_code == 200, reopen.text
        assert reopen.json()["status"] == "open"
        after_reopen = client.get(f"/api/deals/{deal['id']}").json()
        assert after_reopen["open_objections"] == 1
        assert any(r["id"] == objection["id"] for r in client.get(f"/api/deals/{deal['id']}/risks").json())

        # Validation failures
        assert client.patch(
            f"/api/deals/{deal['id']}/concerns/{concern['id']}",
            json={"status": "archived"},
        ).status_code == 422
        assert client.patch(
            f"/api/deals/{deal['id']}/concerns/{concern['id']}",
            json={"owner_id": str(other_owner)},
        ).status_code == 422
        assert client.patch(
            f"/api/deals/{deal['id']}/objections/{objection['id']}",
            json={"label": "  "},
        ).status_code == 422
        assert client.patch(
            f"/api/deals/{deal['id']}/objections/{objection['id']}",
            json={"owner_id": str(other_owner)},
        ).status_code == 422
        assert client.patch(
            f"/api/deals/{deal['id']}/concerns/{concern['id']}",
            json={"extra_field": "nope"},
        ).status_code == 422

        # Cross-workspace isolation and mismatched deal IDs return 404.
        assert client.patch(
            f"/api/deals/{foreign_deal['id']}/concerns/{foreign_concern_id}",
            json={"status": "resolved"},
        ).status_code == 404
        assert client.patch(
            f"/api/deals/{deal['id']}/concerns/{foreign_concern_id}",
            json={"status": "resolved"},
        ).status_code == 404
        assert client.patch(
            f"/api/deals/{foreign_deal['id']}/objections/{foreign_objection_id}",
            json={"status": "resolved"},
        ).status_code == 404
        assert client.patch(
            f"/api/deals/{deal['id']}/objections/{foreign_objection_id}",
            json={"status": "resolved"},
        ).status_code == 404

        other_deal = post_deal(client, company_name="Second Own Deal")
        assert client.patch(
            f"/api/deals/{other_deal['id']}/concerns/{concern['id']}",
            json={"status": "open"},
        ).status_code == 404
        assert client.patch(
            f"/api/deals/{other_deal['id']}/objections/{objection['id']}",
            json={"status": "dismissed"},
        ).status_code == 404


def test_patch_deal_records_deal_events_for_tracked_changes_only(settings):
    from app.database import current_account_id

    actor_id = uuid4()
    other_owner_id = uuid4()

    with workspace_client(settings) as client:
        database = client.app.state.database
        _insert_profile(database, actor_id, TEST_WORKSPACE, "actor@example.invalid", "Actor Owner", role="owner")
        _insert_profile(database, other_owner_id, TEST_WORKSPACE, "rep2@example.invalid", "Rep Two", role="rep")
        client.app.dependency_overrides[current_account_id] = lambda: actor_id

        deal = post_deal(
            client,
            company_name="Event Co",
            deal_value=10000,
            stage="Discovery",
            status="New",
        )
        deal_id = UUID(deal["id"])
        scoped = WorkspaceDatabase(database, TEST_WORKSPACE)
        assert scoped.list_deal_events(deal_id) == []

        # No-op decimal formatting and untracked summary change must not record events.
        res_noop = client.patch(
            f"/api/deals/{deal_id}",
            json={"deal_value": "10000.00", "summary": "Added summary"},
        )
        assert res_noop.status_code == 200, res_noop.text
        assert scoped.list_deal_events(deal_id) == []

        # Tracked changes record one event per changed field with changed_by attribution.
        res_change = client.patch(
            f"/api/deals/{deal_id}",
            json={
                "stage": "Proposal",
                "deal_value": 25000.5,
                "status": "On Track",
                "owner_id": str(other_owner_id),
            },
        )
        assert res_change.status_code == 200, res_change.text
        events = scoped.list_deal_events(deal_id)
        by_field = {event["field"]: event for event in events}
        assert set(by_field) == {"stage", "deal_value", "status", "owner_id"}
        assert by_field["stage"]["old_value"] == "Discovery"
        assert by_field["stage"]["new_value"] == "Proposal"
        assert by_field["deal_value"]["old_value"] == "10000.00"
        assert by_field["deal_value"]["new_value"] == "25000.50"
        assert by_field["status"]["old_value"] == "New"
        assert by_field["status"]["new_value"] == "On Track"
        assert by_field["owner_id"]["old_value"] is None
        assert by_field["owner_id"]["new_value"] == str(other_owner_id)
        assert all(event["changed_by"] == actor_id for event in events)


def test_workspace_timezone_update_and_role_check(settings):
    from app.auth import current_account
    from app.schemas.account import Account

    owner = Account(
        id=uuid4(),
        workspace_id=TEST_WORKSPACE,
        workspace_name="Test workspace",
        workspace_timezone="UTC",
        email="owner@example.invalid",
        full_name="Owner User",
        role="owner",
    )
    rep = owner.model_copy(update={"id": uuid4(), "email": "rep@example.invalid", "role": "rep"})

    with workspace_client(settings) as client:
        # Rep cannot update workspace timezone.
        client.app.dependency_overrides[current_account] = lambda: rep
        denied = client.patch("/api/workspace/timezone", json={"timezone": "Asia/Kolkata"})
        assert denied.status_code == 403

        # Owner can update to a valid IANA timezone, and /api/me reflects persisted value.
        client.app.dependency_overrides[current_account] = lambda: owner
        updated = client.patch("/api/workspace/timezone", json={"timezone": "Asia/Kolkata"})
        assert updated.status_code == 200, updated.text
        assert updated.json()["workspace_timezone"] == "Asia/Kolkata"

        database = client.app.state.database
        with database.engine.connect() as connection:
            from sqlalchemy import select

            persisted = connection.scalar(
                select(database.workspaces.c.timezone).where(database.workspaces.c.id == TEST_WORKSPACE)
            )
            assert persisted == "Asia/Kolkata"

        # Invalid timezone is rejected.
        invalid = client.patch("/api/workspace/timezone", json={"timezone": "Not/A_Zone"})
        assert invalid.status_code == 422
