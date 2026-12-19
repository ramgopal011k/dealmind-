from datetime import UTC, datetime
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.database import WorkspaceDatabase
from app.main import create_app
from conftest import DEAL_INPUT, TEST_WORKSPACE, add_workspace, post_deal, post_note, workspace_client


def test_workspace_gate_never_accepts_request_supplied_identity(settings):
    with TestClient(create_app(settings)) as client:
        assert client.get("/api/health").status_code == 200
        response = client.get("/api/deals", headers={
            "Authorization": f"Bearer {TEST_WORKSPACE}", "X-Workspace-ID": str(TEST_WORKSPACE),
        })
        assert response.status_code == 401
        assert response.headers["www-authenticate"] == "Bearer"


def test_accounts_cannot_read_write_or_generate_ai_across_workspaces(settings, monkeypatch):
    other_workspace = uuid4()
    add_workspace(settings, other_workspace, "Second test workspace")
    with workspace_client(settings, other_workspace) as other:
        foreign_deal = post_deal(other, company_name="Private Second Workspace")
        foreign_id = foreign_deal["id"]
        foreign_note = post_note(other, foreign_id, "The second buyer's security review is blocked.")
        assert other.get(f"/api/deals/{foreign_id}/notes").json() == [foreign_note]

    with workspace_client(settings) as client:
        own_deal = post_deal(client, company_name="First Workspace")
        own_id = own_deal["id"]
        own_note = post_note(client, own_id, "The first buyer's security review is blocked.")

        def fail(*args):
            pytest.fail("A foreign deal reached the AI provider")

        monkeypatch.setattr(client.app.state.llm, "briefing", fail)
        monkeypatch.setattr(client.app.state.llm, "answer", fail)
        paths = [f"/api/deals/{foreign_id}{suffix}" for suffix in ("", "/notes", "/interactions", "/risks")]
        for path in paths:
            response = client.get(path)
            assert response.status_code == 404
            assert response.json() == {"detail": "Deal not found"}
        for path, body in (
            ("/notes", {"content": "Unauthorized note"}),
            ("/interactions", {"content": "Unauthorized interaction"}),
            ("/briefing", None),
            ("/ask", {"question": "What did the customer say?"}),
        ):
            response = client.post(f"/api/deals/{foreign_id}{path}", json=body)
            assert response.status_code == 404

        assert [deal["id"] for deal in client.get("/api/deals").json()] == [own_id]
        assert client.get("/api/deals", params={"search": "Private Second"}).json() == []
        assert client.get(f"/api/deals/{own_id}/notes").json() == [own_note]
        dashboard = client.get("/api/dashboard").json()
        assert dashboard["metrics"]["total_deals"] == 1
        assert dashboard["metrics"]["recent_activity"] == 1
        assert [deal["id"] for deal in dashboard["deals"]] == [own_id]
        assert [note["id"] for note in dashboard["interactions"]] == [own_note["id"]]
        assert [priority["deal"]["id"] for priority in dashboard["priority_deals"]] == [own_id]
        intelligence = client.get("/api/intelligence").json()
        assert [deal["id"] for deal in intelligence["deals"]] == [own_id]
        assert [note["id"] for note in intelligence["interactions"]] == [own_note["id"]]
        assert {signal["deal_id"] for signal in intelligence["objections"]} == {own_id}
        assert intelligence["memory_sync"]["total"] == 1

        forged = client.post("/api/deals", json={**DEAL_INPUT, "workspace_id": str(other_workspace)})
        assert forged.status_code == 422

    with workspace_client(settings, other_workspace) as other:
        assert other.get(f"/api/deals/{foreign_id}/notes").json() == [foreign_note]
        assert {deal["id"] for deal in other.get("/api/deals").json()} == {foreign_id}


def test_owner_and_memory_bank_are_scoped_and_foreign_keys_match_workspace(settings):
    other_workspace = uuid4()
    add_workspace(settings, other_workspace)
    own_profile, foreign_profile = uuid4(), uuid4()
    now = datetime.now(UTC)
    with workspace_client(settings) as client:
        database = client.app.state.database
        with database.engine.begin() as connection:
            connection.execute(database.profiles.insert(), [
                {
                    "id": profile_id, "workspace_id": workspace_id, "role": "member",
                    "email": email, "full_name": name, "created_at": now,
                }
                for profile_id, workspace_id, email, name in (
                    (own_profile, TEST_WORKSPACE, "own@example.invalid", "Own Profile"),
                    (foreign_profile, other_workspace, "other@example.invalid", "Other Profile"),
                )
            ])
        denied = client.post("/api/deals", json={**DEAL_INPUT, "owner": str(foreign_profile)})
        assert denied.status_code == 422
        deal = post_deal(
            client, owner=str(own_profile), industry="Software", location="Test City", employees="51–100",
            website="https://example.invalid", summary="Synthetic opportunity", health_score=0,
        )
        assert deal["health_score"] == 0
        assert deal["owner_id"] == str(own_profile)
        assert deal["owner_name"] == "Own Profile"
        assert deal["updated_at"] == deal["created_at"]
        assert [item["id"] for item in client.get("/api/deals", params={"search": "Own Profile"}).json()] == [
            deal["id"]
        ]
        own_repo = WorkspaceDatabase(database, TEST_WORKSPACE)
        foreign_repo = WorkspaceDatabase(database, other_workspace)
        deal_id = UUID(deal["id"])
        bank = own_repo.ensure_memory_bank(deal_id)
        assert own_repo.get_memory_bank(deal_id) == bank
        assert foreign_repo.get_memory_bank(deal_id) is None
        another_deal_id = UUID(post_deal(client, company_name="Another deal in first workspace")["id"])
        with pytest.raises(IntegrityError), database.engine.begin() as connection:
            connection.execute(database.memory_banks.insert().values(
                workspace_id=other_workspace, deal_id=another_deal_id, bank_id="foreign-bank",
            ))
        with pytest.raises(IntegrityError), database.engine.begin() as connection:
            connection.execute(database.interactions.insert().values(
                id=uuid4(), workspace_id=other_workspace, deal_id=deal_id, interaction_type="note",
                title="", content="Workspace mismatch", timestamp=now, created_at=now,
                memory_sync_status="not_configured",
            ))
        with database.engine.connect() as connection:
            assert connection.scalar(select(database.memory_banks.c.workspace_id)) == TEST_WORKSPACE
