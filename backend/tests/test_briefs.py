import json
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import select

from app.auth import current_account
from app.database import Database, WorkspaceDatabase
from app.main import create_app
from app.schemas.account import Account
from app.schemas.ai import Briefing
from app.services import llm_service
from app.services.quota_service import QuotaLimits, consume_quota, get_usage
from conftest import TEST_WORKSPACE, post_deal, post_note


def completion(payload):
    return httpx.Response(
        200,
        json={
            "id": "chatcmpl-brief-test",
            "object": "chat.completion",
            "created": 1,
            "model": "openai/gpt-oss-20b",
            "choices": [
                {
                    "index": 0,
                    "finish_reason": "stop",
                    "message": {"role": "assistant", "content": json.dumps(payload)},
                }
            ],
        },
    )


def make_account(user_id, workspace_id=TEST_WORKSPACE, email="rep@example.invalid", name="Test Rep"):
    return Account(
        id=user_id,
        workspace_id=workspace_id,
        workspace_name="Test workspace",
        email=email,
        full_name=name,
        role="owner",
    )


def seed_profile(settings, account):
    database = Database(settings)
    try:
        with database.engine.begin() as connection:
            connection.execute(
                database.profiles.insert().values(
                    id=account.id,
                    workspace_id=account.workspace_id,
                    email=account.email,
                    full_name=account.full_name,
                    role=account.role,
                    active=True,
                    created_at=datetime.now(UTC),
                )
            )
    finally:
        database.engine.dispose()


def account_client(settings, account):
    app = create_app(settings)
    app.dependency_overrides[current_account] = lambda: account
    return TestClient(app)


@pytest.fixture
def groq_stub(monkeypatch):
    original_groq = llm_service.Groq

    def install(handler):
        monkeypatch.setattr(
            llm_service,
            "Groq",
            lambda **kwargs: original_groq(
                http_client=httpx.Client(transport=httpx.MockTransport(handler)), **kwargs
            ),
        )

    return install


def _brief_payload_for_latest(request):
    body = json.loads(request.content)
    context = json.loads(body["messages"][1]["content"])
    note = context["interactions"][-1]
    citation = {"interaction_id": note["id"], "quote": note["content"]}
    return completion(
        {
            "overview": [citation],
            "previous_concerns": [],
            "unresolved_objections": [],
            "recent_developments": [citation],
            "suggested_questions": [{"text": "When can security sign off?", "evidence": citation}],
            "recommendations": [{"text": "Send the SOC 2 packet.", "evidence": citation}],
        }
    )


def _assert_quotes_verbatim(brief_json, interactions_by_id):
    assert brief_json["references"], "Expected at least one supporting reference quote"
    for ref in brief_json["references"]:
        source = interactions_by_id[ref["interaction_id"]]
        assert ref["quote"], "Reference quote must be non-empty"
        assert ref["quote"] in source["content"], (
            f"Quote {ref['quote']!r} is not a verbatim substring of {source['content']!r}"
        )


def test_get_brief_returns_saved_brief_immediately_without_calling_groq(settings, groq_stub):
    calls = []

    def respond(request):
        calls.append(request)
        return _brief_payload_for_latest(request)

    groq_stub(respond)
    alice = make_account(uuid4())
    seed_profile(settings, alice)
    configured = settings.model_copy(update={"groq_api_key": SecretStr("test-key")})

    with account_client(configured, alice) as client:
        deal = post_deal(client)
        note = post_note(client, deal["id"], "Buyer asked about SOC 2 compliance before approval.")

        # Seed a ready saved brief matching the latest interaction cursor.
        now = datetime.now(UTC)
        saved_content = Briefing(
            deal_id=deal["id"],
            generated_at=now,
            risk_level="medium",
            customer_overview="Saved overview from prior run.",
            suggested_questions=["Share SOC 2 report?"],
            recommendations=["Send SOC 2 summary."],
            supporting_interaction_ids=[note["id"]],
            references=[
                {
                    "interaction_id": note["id"],
                    "quote": note["content"],
                    "date": note["timestamp"],
                    "type": note["interaction_type"],
                }
            ],
            generation_mode="ai",
            status="ready",
            is_stale=False,
        ).model_dump(mode="json")

        calls.clear()
        database = client.app.state.database
        deal_uuid = UUID(deal["id"])
        note_uuid = UUID(note["id"])
        with database.engine.begin() as connection:
            connection.execute(
                database.briefs.delete().where(database.briefs.c.deal_id == deal_uuid)
            )
            connection.execute(
                database.briefs.insert().values(
                    deal_id=deal_uuid,
                    workspace_id=TEST_WORKSPACE,
                    content=saved_content,
                    source_latest_interaction_id=note_uuid,
                    source_interaction_count=1,
                    generation_mode="ai",
                    status="ready",
                    generated_at=now,
                    updated_at=now,
                )
            )

        res = client.get(f"/api/deals/{deal['id']}/brief")
        assert res.status_code == 200, res.text
        data = res.json()
        assert data["customer_overview"] == "Saved overview from prior run."
        assert data["generation_mode"] == "ai"
        assert data["status"] == "ready"
        assert data["is_stale"] is False
        assert len(calls) == 0


def test_missing_brief_returns_readable_deterministic_brief_with_verbatim_quotes(settings, groq_stub):
    calls = []

    def respond(request):
        calls.append(request)
        return _brief_payload_for_latest(request)

    groq_stub(respond)
    alice = make_account(uuid4())
    seed_profile(settings, alice)
    configured = settings.model_copy(update={"groq_api_key": SecretStr("test-key")})

    with account_client(configured, alice) as client:
        deal = post_deal(client)
        note_text = "The buyer has not approved the security review and asked about data residency."
        note = post_note(client, deal["id"], note_text)

        # Remove any brief saved during post_note to simulate a legacy deal with no brief yet.
        database = client.app.state.database
        with database.engine.begin() as connection:
            connection.execute(
                database.briefs.delete().where(database.briefs.c.deal_id == UUID(deal["id"]))
            )
        calls.clear()

        res = client.get(f"/api/deals/{deal['id']}/brief")
        assert res.status_code == 200, res.text
        data = res.json()
        assert data["customer_overview"]
        assert data["generation_mode"] == "deterministic"
        assert data["status"] == "updating"
        _assert_quotes_verbatim(data, {note["id"]: note})
        # Background refresh ran after returning the immediate deterministic brief.
        assert len(calls) == 1

        # Subsequent open immediately serves the refreshed AI brief with zero extra calls.
        refreshed = client.get(f"/api/deals/{deal['id']}/brief")
        assert refreshed.status_code == 200
        assert refreshed.json()["generation_mode"] == "ai"
        assert refreshed.json()["status"] == "ready"
        assert len(calls) == 1


def test_saving_interaction_marks_brief_stale_and_refreshes_with_auto_brief_quota(settings, groq_stub, monkeypatch):
    calls = []

    def respond(request):
        calls.append(request)
        return _brief_payload_for_latest(request)

    groq_stub(respond)
    alice = make_account(uuid4())
    seed_profile(settings, alice)
    configured = settings.model_copy(
        update={
            "groq_api_key": SecretStr("test-key"),
            "ai_daily_auto_brief_limit": 2,
            "ai_daily_manual_brief_limit": 2,
        }
    )

    from app.routes import interactions as interactions_route

    observed_statuses = []
    original_generate = interactions_route.generate_and_save_brief

    async def spy_generate(database, deal_id, *args, **kwargs):
        with database.engine.connect() as connection:
            status = connection.scalar(
                select(database.briefs.c.status).where(database.briefs.c.deal_id == deal_id)
            )
            observed_statuses.append(status)
        return await original_generate(database, deal_id, *args, **kwargs)

    monkeypatch.setattr(interactions_route, "generate_and_save_brief", spy_generate)

    with account_client(configured, alice) as client:
        deal = post_deal(client)
        first = post_note(client, deal["id"], "Initial discovery call on renewal workflow.")
        assert len(calls) == 1

        second = post_note(client, deal["id"], "Security review is still pending legal approval.")
        assert observed_statuses[-1] == "stale"
        assert len(calls) == 2

        ws_db = WorkspaceDatabase(client.app.state.database, TEST_WORKSPACE)
        limits = QuotaLimits.from_settings(configured)
        usage = get_usage(ws_db, alice.id, limits=limits)
        assert usage["auto_brief_count"] == 2
        assert usage["manual_brief_count"] == 0

        # Brief is now refreshed for the second note.
        brief = client.get(f"/api/deals/{deal['id']}/brief").json()
        assert brief["generation_mode"] == "ai"
        assert brief["status"] == "ready"
        assert brief["is_stale"] is False
        assert second["id"] in brief["supporting_interaction_ids"]
        assert first["id"] != second["id"]


def test_stale_brief_self_heals_on_next_get_without_blocking_read(settings, groq_stub):
    calls = []

    def respond(request):
        calls.append(request)
        return _brief_payload_for_latest(request)

    groq_stub(respond)
    alice = make_account(uuid4())
    seed_profile(settings, alice)
    configured = settings.model_copy(update={"groq_api_key": SecretStr("test-key")})

    with account_client(configured, alice) as client:
        deal = post_deal(client)
        note = post_note(client, deal["id"], "Buyer requested SSO and audit logs.")

        # Simulate a restart dropping the background task while the brief remained stale.
        database = client.app.state.database
        with database.engine.begin() as connection:
            connection.execute(
                database.briefs.update()
                .where(database.briefs.c.deal_id == UUID(deal["id"]))
                .values(status="stale")
            )
        calls.clear()

        res = client.get(f"/api/deals/{deal['id']}/brief")
        assert res.status_code == 200
        assert res.json()["status"] == "updating"
        assert res.json()["is_stale"] is True
        assert res.json()["customer_overview"]
        assert len(calls) == 1

        # Next read serves healed ready brief.
        healed = client.get(f"/api/deals/{deal['id']}/brief").json()
        assert healed["status"] == "ready"
        assert healed["is_stale"] is False
        assert note["id"] in healed["supporting_interaction_ids"]


def test_manual_brief_uses_manual_quota_and_falls_back_on_exhaustion_or_outage(settings, groq_stub):
    should_fail = {"value": False}
    calls = []

    def respond(request):
        calls.append(request)
        if should_fail["value"]:
            return httpx.Response(503, json={"error": {"message": "Service down"}})
        return _brief_payload_for_latest(request)

    groq_stub(respond)
    alice = make_account(uuid4())
    seed_profile(settings, alice)
    configured = settings.model_copy(
        update={
            "groq_api_key": SecretStr("test-key"),
            "ai_daily_auto_brief_limit": 1,
            "ai_daily_manual_brief_limit": 1,
        }
    )

    with account_client(configured, alice) as client:
        deal = post_deal(client)
        note_text = "Procurement blocked purchase pending security review and pricing clarity."
        note = post_note(client, deal["id"], note_text)

        # Auto brief quota is now exhausted (1/1). Manual refresh must still run with AI!
        manual_ai = client.post(f"/api/deals/{deal['id']}/briefing")
        assert manual_ai.status_code == 200
        assert manual_ai.json()["generation_mode"] == "ai"
        assert manual_ai.json()["status"] == "ready"

        # Now manual quota is also exhausted (1/1). Next manual refresh falls back deterministically.
        calls_before = len(calls)
        manual_fallback = client.post(f"/api/deals/{deal['id']}/briefing")
        assert manual_fallback.status_code == 200
        assert manual_fallback.json()["generation_mode"] == "deterministic"
        assert manual_fallback.json()["status"] == "ready"
        assert len(calls) == calls_before
        _assert_quotes_verbatim(manual_fallback.json(), {note["id"]: note})

        ws_db = WorkspaceDatabase(client.app.state.database, TEST_WORKSPACE)
        usage = get_usage(ws_db, alice.id, limits=QuotaLimits.from_settings(configured))
        assert usage["auto_brief_count"] == 1
        assert usage["manual_brief_count"] == 1

    # Also test Groq outage with available quota falls back cleanly to deterministic.
    bob = make_account(uuid4(), email="bob@example.invalid", name="Bob")
    seed_profile(settings, bob)
    should_fail["value"] = True
    with account_client(configured, bob) as bob_client:
        deal = post_deal(bob_client)
        note = post_note(bob_client, deal["id"], "Buyer raised a concern about data residency.")
        res = bob_client.post(f"/api/deals/{deal['id']}/briefing")
        assert res.status_code == 200
        assert res.json()["generation_mode"] == "deterministic"
        assert res.json()["status"] == "ready"
        _assert_quotes_verbatim(res.json(), {note["id"]: note})


def test_auto_brief_quota_exhaustion_never_blocks_saving_interactions(settings, groq_stub):
    calls = []

    def respond(request):
        calls.append(request)
        return _brief_payload_for_latest(request)

    groq_stub(respond)
    alice = make_account(uuid4())
    seed_profile(settings, alice)
    configured = settings.model_copy(
        update={
            "groq_api_key": SecretStr("test-key"),
            "ai_daily_auto_brief_limit": 1,
            "ai_daily_manual_brief_limit": 5,
        }
    )

    with account_client(configured, alice) as client:
        deal = post_deal(client)
        ws_db = WorkspaceDatabase(client.app.state.database, TEST_WORKSPACE)
        consume_quota(ws_db, alice.id, "auto_brief", 1)

        note = post_note(client, deal["id"], "Buyer mentioned budget freeze until February.")
        assert len(calls) == 0
        brief = client.get(f"/api/deals/{deal['id']}/brief").json()
        assert brief["generation_mode"] == "deterministic"
        assert brief["status"] == "ready"
        _assert_quotes_verbatim(brief, {note["id"]: note})


def test_fresh_updating_brief_does_not_schedule_duplicate_task(settings, groq_stub):
    calls = []

    def respond(request):
        calls.append(request)
        return _brief_payload_for_latest(request)

    groq_stub(respond)
    alice = make_account(uuid4())
    seed_profile(settings, alice)
    configured = settings.model_copy(update={"groq_api_key": SecretStr("test-key")})

    with account_client(configured, alice) as client:
        deal = post_deal(client)
        post_note(client, deal["id"], "Buyer asked about SSO timeline.")

        # Mark the brief as recently updating (well within timeout).
        database = client.app.state.database
        with database.engine.begin() as connection:
            connection.execute(
                database.briefs.update()
                .where(database.briefs.c.deal_id == UUID(deal["id"]))
                .values(status="updating", updated_at=datetime.now(UTC) - timedelta(seconds=10))
            )
        calls.clear()

        res = client.get(f"/api/deals/{deal['id']}/brief")
        assert res.status_code == 200
        assert res.json()["status"] == "updating"
        assert len(calls) == 0


def test_expired_updating_brief_retries_and_schedules_regeneration(settings, groq_stub):
    calls = []

    def respond(request):
        calls.append(request)
        return _brief_payload_for_latest(request)

    groq_stub(respond)
    alice = make_account(uuid4())
    seed_profile(settings, alice)
    configured = settings.model_copy(update={"groq_api_key": SecretStr("test-key")})

    with account_client(configured, alice) as client:
        deal = post_deal(client)
        note = post_note(client, deal["id"], "Buyer requested SOC 2 Type II report.")

        # Simulate a stuck background task whose updated_at is past the timeout.
        expired_at = datetime.now(UTC) - timedelta(seconds=180)
        database = client.app.state.database
        with database.engine.begin() as connection:
            connection.execute(
                database.briefs.update()
                .where(database.briefs.c.deal_id == UUID(deal["id"]))
                .values(status="updating", updated_at=expired_at)
            )
        calls.clear()

        res = client.get(f"/api/deals/{deal['id']}/brief")
        assert res.status_code == 200
        assert res.json()["status"] == "updating"
        assert len(calls) == 1

        # Subsequent read sees the healed ready brief with no extra LLM call.
        healed = client.get(f"/api/deals/{deal['id']}/brief").json()
        assert healed["status"] == "ready"
        assert healed["generation_mode"] == "ai"
        assert healed["is_stale"] is False
        assert note["id"] in healed["supporting_interaction_ids"]
        assert len(calls) == 1


def test_expired_updating_brief_without_llm_falls_back_cleanly(settings):
    alice = make_account(uuid4())
    seed_profile(settings, alice)
    unconfigured = settings.model_copy(update={"groq_api_key": None})

    with account_client(unconfigured, alice) as client:
        deal = post_deal(client)
        note = post_note(client, deal["id"], "Legal review is delaying signature.")

        # Simulate a stuck "updating" brief with no LLM configured.
        expired_at = datetime.now(UTC) - timedelta(seconds=180)
        database = client.app.state.database
        with database.engine.begin() as connection:
            connection.execute(
                database.briefs.update()
                .where(database.briefs.c.deal_id == UUID(deal["id"]))
                .values(status="updating", updated_at=expired_at)
            )

        res = client.get(f"/api/deals/{deal['id']}/brief")
        assert res.status_code == 200
        data = res.json()
        assert data["status"] == "ready"
        assert data["generation_mode"] == "deterministic"
        assert data["is_stale"] is False
        _assert_quotes_verbatim(data, {note["id"]: note})

        with database.engine.connect() as connection:
            stored_status = connection.scalar(
                select(database.briefs.c.status).where(
                    database.briefs.c.deal_id == UUID(deal["id"])
                )
            )
        assert stored_status == "ready"
