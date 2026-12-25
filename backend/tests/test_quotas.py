import json
from datetime import UTC, datetime
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr, ValidationError
from sqlalchemy import select

from app.auth import current_account
from app.config import Settings
from app.database import Database, WorkspaceDatabase
from app.main import create_app
from app.schemas.account import Account
from app.services import llm_service
from app.services.quota_service import AIQuotaExceeded, QuotaLimits, consume_quota, get_usage
from conftest import TEST_WORKSPACE, post_deal, post_note


def completion(payload):
    return httpx.Response(
        200,
        json={
            "id": "chatcmpl-quota-test",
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


def make_account(user_id, workspace_id=TEST_WORKSPACE, email="user@example.invalid", name="Test User", role="rep"):
    return Account(
        id=user_id,
        workspace_id=workspace_id,
        workspace_name="Test workspace",
        email=email,
        full_name=name,
        role=role,
    )


def seed_profiles(settings, *accounts):
    now = datetime.now(UTC)
    database = Database(settings)
    try:
        with database.engine.begin() as connection:
            connection.execute(
                database.profiles.insert(),
                [
                    {
                        "id": account.id,
                        "workspace_id": account.workspace_id,
                        "email": account.email,
                        "full_name": account.full_name,
                        "role": account.role,
                        "active": True,
                        "created_at": now,
                    }
                    for account in accounts
                ],
            )
    finally:
        database.engine.dispose()


def account_client(settings, account):
    app = create_app(settings)
    app.dependency_overrides[current_account] = lambda: account
    return TestClient(app)


@pytest.fixture
def groq_counter(monkeypatch):
    original_groq = llm_service.Groq
    calls = []

    def respond(request):
        calls.append(request)
        body = json.loads(request.content)
        schema_name = body["response_format"]["json_schema"]["name"]
        context = json.loads(body["messages"][1]["content"])
        note = context["interactions"][0]
        citation = {"interaction_id": note["id"], "quote": note["content"]}
        if schema_name == "BriefingOutput":
            return completion(
                {
                    "overview": [citation],
                    "previous_concerns": [],
                    "unresolved_objections": [],
                    "recent_developments": [],
                    "suggested_questions": [],
                    "recommendations": [],
                }
            )
        return completion({"quotes": [citation], "suggestions": []})

    monkeypatch.setattr(
        llm_service,
        "Groq",
        lambda **kwargs: original_groq(
            http_client=httpx.Client(transport=httpx.MockTransport(respond)), **kwargs
        ),
    )
    return calls


def test_quota_config_defaults_env_overrides_and_validation(monkeypatch):
    defaults = Settings(_env_file=None)
    assert defaults.ai_daily_ask_limit == 30
    assert defaults.ai_daily_auto_brief_limit == 15
    assert defaults.ai_daily_manual_brief_limit == 10

    monkeypatch.setenv("AI_DAILY_ASK_LIMIT", "7")
    monkeypatch.setenv("AI_DAILY_AUTO_BRIEF_LIMIT", "5")
    monkeypatch.setenv("AI_DAILY_MANUAL_BRIEF_LIMIT", "3")
    overridden = Settings(_env_file=None)
    assert overridden.ai_daily_ask_limit == 7
    assert overridden.ai_daily_auto_brief_limit == 5
    assert overridden.ai_daily_manual_brief_limit == 3

    for field in ("ai_daily_ask_limit", "ai_daily_auto_brief_limit", "ai_daily_manual_brief_limit"):
        with pytest.raises(ValidationError):
            Settings(_env_file=None, **{field: 0})


def test_ask_quota_blocks_request_over_limit_without_calling_groq(settings, groq_counter):
    alice = make_account(uuid4(), email="alice@example.invalid", name="Alice", role="owner")
    seed_profiles(settings, alice)
    configured = settings.model_copy(
        update={"groq_api_key": SecretStr("test-key"), "ai_daily_ask_limit": 2}
    )

    with account_client(configured, alice) as client:
        deal = post_deal(client)
        post_note(client, deal["id"], "Buyer confirmed SOC 2 review is required.")
        groq_counter.clear()

        first = client.post(f"/api/deals/{deal['id']}/ask", json={"question": "What about SOC 2?"})
        second = client.post(f"/api/deals/{deal['id']}/ask", json={"question": "What about security?"})
        assert first.status_code == second.status_code == 200
        assert len(groq_counter) == 2

        blocked = client.post(f"/api/deals/{deal['id']}/ask", json={"question": "One more question?"})
        assert blocked.status_code == 429
        assert len(groq_counter) == 2  # Groq must NOT be called on rejected request

        retry_after = int(blocked.headers["Retry-After"])
        assert retry_after >= 1
        payload = blocked.json()
        assert payload["bucket"] == "ask"
        assert payload["limit"] == 2
        resets_at = datetime.fromisoformat(payload["resets_at"].replace("Z", "+00:00"))
        assert resets_at.tzinfo is not None
        assert resets_at.hour == 0 and resets_at.minute == 0 and resets_at.second == 0
        assert payload["detail"]

        database = client.app.state.database
        with database.engine.connect() as connection:
            row = connection.execute(
                select(database.ai_usage).where(database.ai_usage.c.user_id == alice.id)
            ).mappings().one()
            assert row["ask_count"] == 2  # Never increments past limit


def test_brief_buckets_and_ask_are_tracked_independently(settings, groq_counter):
    alice = make_account(uuid4(), email="alice@example.invalid", name="Alice", role="owner")
    seed_profiles(settings, alice)
    configured = settings.model_copy(
        update={
            "groq_api_key": SecretStr("test-key"),
            "ai_daily_ask_limit": 2,
            "ai_daily_auto_brief_limit": 1,
            "ai_daily_manual_brief_limit": 2,
        }
    )

    with account_client(configured, alice) as client:
        deal = post_deal(client)
        post_note(client, deal["id"], "Buyer requested an updated pricing sheet.")
        ws_db = WorkspaceDatabase(client.app.state.database, TEST_WORKSPACE)
        limits = QuotaLimits.from_settings(configured)
        groq_counter.clear()

        # post_note already consumed the 1 allowed auto_brief slot in background.
        with pytest.raises(AIQuotaExceeded) as exc_info:
            consume_quota(ws_db, alice.id, "auto_brief", limits.auto_brief)
        assert exc_info.value.bucket == "auto_brief"
        assert exc_info.value.limit == 1
        assert exc_info.value.used == 1
        assert exc_info.value.retry_after >= 1

        # Exhausting auto_brief must NOT block manual_brief or ask.
        manual_1 = client.post(f"/api/deals/{deal['id']}/briefing")
        manual_2 = client.post(f"/api/deals/{deal['id']}/briefing")
        assert manual_1.status_code == manual_2.status_code == 200
        assert manual_1.json()["generation_mode"] == "ai"
        assert manual_2.json()["generation_mode"] == "ai"
        # Exhausting manual_brief falls back to deterministic brief without calling Groq.
        manual_3 = client.post(f"/api/deals/{deal['id']}/briefing")
        assert manual_3.status_code == 200
        assert manual_3.json()["generation_mode"] == "deterministic"
        assert manual_3.json()["status"] == "ready"

        ask_res = client.post(f"/api/deals/{deal['id']}/ask", json={"question": "Any pricing note?"})
        assert ask_res.status_code == 200
        assert len(groq_counter) == 3  # 2 manual briefs + 1 ask

        usage = get_usage(ws_db, alice.id, limits=limits)
        assert usage["ask_count"] == 1
        assert usage["auto_brief_count"] == 1
        assert usage["manual_brief_count"] == 2
        assert usage["limits"] == {"ask": 2, "auto_brief": 1, "manual_brief": 2}
        assert usage["remaining"] == {"ask": 1, "auto_brief": 0, "manual_brief": 0}


def test_quotas_are_independent_per_user_within_same_workspace(settings, groq_counter):
    alice = make_account(uuid4(), email="alice@example.invalid", name="Alice", role="owner")
    bob = make_account(uuid4(), email="bob@example.invalid", name="Bob", role="rep")
    seed_profiles(settings, alice, bob)
    configured = settings.model_copy(
        update={"groq_api_key": SecretStr("test-key"), "ai_daily_ask_limit": 1}
    )

    with account_client(configured, alice) as alice_client:
        deal = post_deal(alice_client)
        post_note(alice_client, deal["id"], "Buyer wants SSO enabled.")
        groq_counter.clear()
        assert alice_client.post(f"/api/deals/{deal['id']}/ask", json={"question": "SSO?"}).status_code == 200
        assert alice_client.post(f"/api/deals/{deal['id']}/ask", json={"question": "Again?"}).status_code == 429

    with account_client(configured, bob) as bob_client:
        # Same workspace, different user -> full quota available
        res = bob_client.post(f"/api/deals/{deal['id']}/ask", json={"question": "SSO?"})
        assert res.status_code == 200
        assert len(groq_counter) == 2


def test_quotas_persist_across_app_restarts(settings, groq_counter):
    alice = make_account(uuid4(), email="alice@example.invalid", name="Alice", role="owner")
    seed_profiles(settings, alice)
    configured = settings.model_copy(
        update={"groq_api_key": SecretStr("test-key"), "ai_daily_ask_limit": 1}
    )

    with account_client(configured, alice) as first_app:
        deal = post_deal(first_app)
        post_note(first_app, deal["id"], "Buyer asked about uptime SLA.")
        groq_counter.clear()
        assert first_app.post(f"/api/deals/{deal['id']}/ask", json={"question": "SLA?"}).status_code == 200

    with account_client(configured, alice) as restarted_app:
        blocked = restarted_app.post(f"/api/deals/{deal['id']}/ask", json={"question": "SLA again?"})
        assert blocked.status_code == 429
        assert len(groq_counter) == 1


def test_interaction_saves_succeed_even_when_all_quotas_exhausted(settings, groq_counter):
    alice = make_account(uuid4(), email="alice@example.invalid", name="Alice", role="owner")
    seed_profiles(settings, alice)
    configured = settings.model_copy(
        update={
            "groq_api_key": SecretStr("test-key"),
            "ai_daily_ask_limit": 1,
            "ai_daily_auto_brief_limit": 1,
            "ai_daily_manual_brief_limit": 1,
        }
    )

    with account_client(configured, alice) as client:
        deal = post_deal(client)
        post_note(client, deal["id"], "Initial discovery call note.")
        ws_db = WorkspaceDatabase(client.app.state.database, TEST_WORKSPACE)
        limits = QuotaLimits.from_settings(configured)
        # post_note already consumed the 1 allowed auto_brief slot.
        assert client.post(f"/api/deals/{deal['id']}/ask", json={"question": "Summary?"}).status_code == 200
        assert client.post(f"/api/deals/{deal['id']}/briefing").status_code == 200

        # All three buckets exhausted: ask returns 429, manual brief falls back cleanly.
        assert client.post(f"/api/deals/{deal['id']}/ask", json={"question": "Blocked?"}).status_code == 429
        fallback_brief = client.post(f"/api/deals/{deal['id']}/briefing")
        assert fallback_brief.status_code == 200
        assert fallback_brief.json()["generation_mode"] == "deterministic"
        with pytest.raises(AIQuotaExceeded):
            consume_quota(ws_db, alice.id, "auto_brief", limits.auto_brief)

        # Saving interactions via both /notes and /interactions must always succeed
        note_res = client.post(
            f"/api/deals/{deal['id']}/notes",
            json={"content": "Saved while quotas are exhausted.", "interaction_type": "note"},
        )
        interaction_res = client.post(
            f"/api/deals/{deal['id']}/interactions",
            json={"content": "Follow-up call saved while exhausted.", "interaction_type": "call"},
        )
        assert note_res.status_code == 201
        assert interaction_res.status_code == 201
