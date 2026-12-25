import json

import httpx
import pytest
from pydantic import SecretStr

from app.schemas.ai import INSUFFICIENT_RECORDS
from app.services import llm_service
from conftest import post_deal, post_note, workspace_client


@pytest.fixture
def provider(monkeypatch, settings):
    original_groq = llm_service.Groq

    def open_client(handler):
        monkeypatch.setattr(
            llm_service,
            "Groq",
            lambda **kwargs: original_groq(
                http_client=httpx.Client(transport=httpx.MockTransport(handler)), **kwargs
            ),
        )
        return workspace_client(settings.model_copy(update={"groq_api_key": SecretStr("test-key")}))

    return open_client


def completion(payload):
    return httpx.Response(
        200,
        json={
            "id": "chatcmpl-test",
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


def test_meeting_briefing_and_evidence_backed_answer(provider):
    security = "The buyer asked about security and has not approved the compliance review."
    postponement = "The buyer postponed the purchase because the security review is pending."

    def respond(request):
        assert request.url.path.endswith("/chat/completions")
        body = json.loads(request.content)
        context = json.loads(body["messages"][1]["content"])
        assert context["deal"]["id"] == deal_id
        assert [item["id"] for item in context["interactions"]] == [first["id"], second["id"]]
        schema = body["response_format"]["json_schema"]
        assert schema["strict"] is True
        security_quote = {"interaction_id": first["id"], "quote": security}
        delay_quote = {"interaction_id": second["id"], "quote": postponement}
        if schema["name"] == "BriefingOutput":
            return completion(
                {
                    "overview": [delay_quote],
                    "previous_concerns": [security_quote],
                    "unresolved_objections": [security_quote],
                    "recent_developments": [delay_quote],
                    "suggested_questions": [
                        {"text": "What is still needed for approval?", "evidence": security_quote}
                    ],
                    "recommendations": [
                        {"text": "Bring the security documentation.", "evidence": delay_quote}
                    ],
                }
            )
        if context["question"] == "Why was the purchase postponed?":
            return completion({"quotes": [delay_quote], "suggestions": []})
        return completion({"quotes": [], "suggestions": []})

    with provider(respond) as client:
        deal_id = post_deal(client)["id"]
        first = post_note(client, deal_id, security)
        second = post_note(client, deal_id, postponement, interaction_type="meeting")
        other_id = post_deal(client, company_name="Other customer")["id"]
        post_note(client, other_id, "Confidential note for another deal.")

        prefix = f"/api/deals/{deal_id}"
        assert client.get(f"{prefix}/notes").json() == [first, second]
        brief = client.post(f"{prefix}/briefing")
        assert brief.status_code == 200, brief.text
        finding = {"label": security, "source_interaction_ids": [str(first["id"])]}
        assert brief.json()["risk_level"] == "high"
        assert brief.json()["previous_concerns"] == [finding]
        assert brief.json()["unresolved_objections"] == [finding]
        assert brief.json()["recent_developments"] == [postponement]
        assert brief.json()["suggested_questions"] == ["What is still needed for approval?"]
        assert brief.json()["recommendations"] == ["Bring the security documentation."]
        assert brief.json()["supporting_interaction_ids"] == [first["id"], second["id"]]
        assert [ref["interaction_id"] for ref in brief.json()["references"]] == [
            first["id"], second["id"]
        ]
        answer = client.post(f"{prefix}/ask", json={"question": "Why was the purchase postponed?"})
        assert answer.status_code == 200, answer.text
        assert postponement in answer.json()["answer"]
        assert answer.json()["supporting_interaction_ids"] == [second["id"]]
        assert answer.json()["evidence"] == [{
            "interaction_id": second["id"], "quote": postponement,
            "type": "meeting", "date": second["timestamp"],
            "contact_id": None, "contact_name": None,
        }]
        unknown = client.post(f"{prefix}/ask", json={"question": "Who signed the agreement?"})
        assert unknown.status_code == 200
        assert unknown.json()["answer"] == INSUFFICIENT_RECORDS
        assert unknown.json()["supporting_interaction_ids"] == []


@pytest.mark.parametrize("use_other_deal", [True, False])
def test_rejects_invalid_citations(provider, use_other_deal):
    note_text = "The buyer asked about data retention."

    def respond(_request):
        citation = {"interaction_id": note_id, "quote": quote}
        return completion({"quotes": [citation], "suggestions": []})

    with provider(respond) as client:
        deal_id = post_deal(client)["id"]
        note = post_note(client, deal_id, note_text)
        other_id = post_deal(client, company_name="Other customer")["id"]
        other_note = post_note(client, other_id, note_text)
        note_id = other_note["id"] if use_other_deal else note["id"]
        quote = note_text if use_other_deal else "The buyer approved the contract."
        response = client.post(f"/api/deals/{deal_id}/ask", json={"question": "What happened?"})
        assert response.status_code == 502
        assert response.json() == {"detail": "AI returned invalid evidence"}


def test_ai_without_key_or_history(client):
    deal_id = post_deal(client)["id"]
    prefix = f"/api/deals/{deal_id}"
    empty = client.post(f"{prefix}/ask", json={"question": "What happened?"})
    assert empty.status_code == 200
    assert empty.json()["answer"] == INSUFFICIENT_RECORDS
    briefing = client.post(f"{prefix}/briefing")
    assert briefing.status_code == 200
    assert briefing.json()["supporting_interaction_ids"] == []
    assert client.post(f"{prefix}/ask", json={"question": "  "}).status_code == 422

    post_note(client, deal_id, "The buyer asked for a security review.")
    fallback = client.post(f"{prefix}/briefing")
    assert fallback.status_code == 200
    assert fallback.json()["generation_mode"] == "deterministic"
    assert fallback.json()["status"] == "ready"
    assert fallback.json()["references"][0]["quote"] == "The buyer asked for a security review"
    unavailable = client.post(f"{prefix}/ask", json={"question": "What happened?"})
    assert unavailable.status_code == 503
    assert unavailable.json() == {"detail": "Groq is not configured"}


def test_briefing_restores_original_punctuation_and_omits_unsupported_items(provider):
    original = "OpenAI funded a working-capital loan to support the build-out."

    def respond(_request):
        supported = {"interaction_id": note_id, "quote": original.replace("-", "‑")}
        unsupported = {"interaction_id": note_id, "quote": "The loan was cancelled."}
        return completion({
            "overview": [supported],
            "previous_concerns": [],
            "unresolved_objections": [unsupported],
            "recent_developments": [supported, unsupported],
            "suggested_questions": [],
            "recommendations": [{"text": "Discuss the cancellation.", "evidence": unsupported}],
        })

    with provider(respond) as client:
        deal_id = post_deal(client)["id"]
        note_id = post_note(client, deal_id, original)["id"]
        response = client.post(f"/api/deals/{deal_id}/briefing")
        assert response.status_code == 200
        body = response.json()
        assert original in body["customer_overview"]
        assert body["references"][0]["quote"] == original
        assert body["recent_developments"] == [original]
        assert body["unresolved_objections"] == body["recommendations"] == []


@pytest.mark.parametrize(("delay", "expected_calls", "expected_status"), [(1, 2, 200), (24, 1, 429)])
def test_rate_limit_retry_within_request_budget(
    provider, monkeypatch, delay, expected_calls, expected_status
):
    calls = []
    sleeps = []
    monkeypatch.setattr(llm_service, "sleep", sleeps.append)

    def respond(request):
        calls.append(request)
        if len(calls) == 1:
            return httpx.Response(429, headers={"Retry-After": str(delay)}, json={
                "error": {"message": "Rate limit reached"}
            })
        return completion({"quotes": [], "suggestions": []})

    with provider(respond) as client:
        deal_id = post_deal(client)["id"]
        post_note(client, deal_id, "The buyer requested a follow-up.")
        # Ignore the background auto-brief call triggered by saving the interaction.
        calls.clear()
        sleeps.clear()
        response = client.post(f"/api/deals/{deal_id}/ask", json={"question": "Who signed?"})
        assert response.status_code == expected_status
        assert len(calls) == expected_calls
        if expected_status == 429:
            assert response.headers["Retry-After"] == str(delay)
            assert "rate limited" in response.json()["detail"]
            assert sleeps == []
        else:
            assert sleeps == [delay]


@pytest.mark.parametrize("recovers", [True, False])
def test_provider_invalid_json_gets_one_compact_retry(provider, recovers):
    requests = []

    def respond(request):
        requests.append(json.loads(request.content))
        if len(requests) == 2 and recovers:
            return completion({"quotes": [], "suggestions": []})
        return httpx.Response(400, json={
            "error": {"code": "json_validate_failed", "message": "Failed to generate JSON."}
        })

    with provider(respond) as client:
        deal_id = post_deal(client)["id"]
        post_note(client, deal_id, "The buyer requested a security review.")
        # Ignore the background auto-brief call triggered by saving the interaction.
        requests.clear()
        response = client.post(f"/api/deals/{deal_id}/ask", json={"question": "Who signed?"})
        assert len(requests) == 2
        assert "compact JSON object" in requests[1]["messages"][0]["content"]
        if recovers:
            assert response.status_code == 200
            assert response.json()["answer"] == INSUFFICIENT_RECORDS
        else:
            assert response.status_code == 502
            assert response.json() == {"detail": "AI returned an invalid response"}


def test_openai_compatible_endpoint_works_without_api_key(monkeypatch, settings):
    seen = {}

    def handler(request):
        seen["url"] = str(request.url)
        seen["auth"] = request.headers.get("authorization")
        seen["body"] = json.loads(request.content)
        context = json.loads(seen["body"]["messages"][1]["content"])
        interaction_id = context["interactions"][0]["id"]
        quote = {"interaction_id": interaction_id, "quote": note_text}
        if seen["body"]["response_format"]["json_schema"]["name"] == "BriefingOutput":
            return completion({
                "overview": [quote],
                "previous_concerns": [],
                "unresolved_objections": [],
                "recent_developments": [],
                "suggested_questions": [],
                "recommendations": [],
            })
        return completion({"quotes": [quote], "suggestions": []})

    original_client = llm_service.httpx.Client
    monkeypatch.setattr(
        llm_service.httpx,
        "Client",
        lambda **kwargs: original_client(transport=httpx.MockTransport(handler), **kwargs),
    )
    configured = settings.model_copy(
        update={
            "groq_api_key": None,
            "llm_base_url": "http://localhost:11434/v1",
            "llm_api_key": None,
            "llm_model": "llama3.2",
        }
    )
    note_text = "The buyer requested SOC 2 documentation."
    with workspace_client(configured) as client:
        deal_id = post_deal(client)["id"]
        note_id = post_note(client, deal_id, note_text)["id"]
        response = client.post(f"/api/deals/{deal_id}/ask", json={"question": "What did they request?"})
        assert response.status_code == 200, response.text
        assert seen["url"] == "http://localhost:11434/v1/chat/completions"
        assert seen["auth"] is None
        assert seen["body"]["model"] == "llama3.2"
        assert note_text in response.json()["answer"]


def test_openai_compatible_sends_api_key_and_never_logs_it(monkeypatch, settings, caplog):
    secret = "sk-super-secret-do-not-log-12345"
    seen_auth = {}

    def handler(request):
        seen_auth["value"] = request.headers.get("authorization")
        return httpx.Response(500, json={"error": {"message": "upstream failure"}})

    original_client = llm_service.httpx.Client
    monkeypatch.setattr(
        llm_service.httpx,
        "Client",
        lambda **kwargs: original_client(transport=httpx.MockTransport(handler), **kwargs),
    )
    configured = settings.model_copy(
        update={
            "groq_api_key": None,
            "llm_base_url": "https://llm.example.test/v1",
            "llm_api_key": SecretStr(secret),
            "llm_model": "custom-model",
        }
    )
    with caplog.at_level("WARNING"), workspace_client(configured) as client:
        deal_id = post_deal(client)["id"]
        post_note(client, deal_id, "Customer asked about pricing.")
        response = client.post(f"/api/deals/{deal_id}/ask", json={"question": "What about pricing?"})
        assert response.status_code == 503
        assert seen_auth["value"] == f"Bearer {secret}"
        assert secret not in caplog.text
        assert secret not in response.text


def test_unsupported_strict_json_schema_shows_clear_message_and_keeps_fallback(monkeypatch, settings):
    def handler(_request):
        return httpx.Response(
            400,
            json={"error": {"message": "response_format type json_schema with strict mode is not supported"}},
        )

    original_client = llm_service.httpx.Client
    monkeypatch.setattr(
        llm_service.httpx,
        "Client",
        lambda **kwargs: original_client(transport=httpx.MockTransport(handler), **kwargs),
    )
    configured = settings.model_copy(
        update={
            "groq_api_key": None,
            "llm_base_url": "http://localhost:11434/v1",
            "llm_api_key": None,
            "llm_model": "tiny-local-model",
        }
    )
    with workspace_client(configured) as client:
        deal_id = post_deal(client)["id"]
        post_note(client, deal_id, "The buyer asked for a security review.")
        ask_resp = client.post(f"/api/deals/{deal_id}/ask", json={"question": "What happened?"})
        assert ask_resp.status_code == 503
        assert "strict json schema" in ask_resp.json()["detail"].lower()

        brief_resp = client.post(f"/api/deals/{deal_id}/briefing")
        assert brief_resp.status_code == 200
        assert brief_resp.json()["generation_mode"] == "deterministic"
        assert brief_resp.json()["status"] == "ready"


def test_llm_timeout_seconds_custom_vs_groq_default(settings):
    custom_default = llm_service.LLMService(
        settings.model_copy(
            update={"groq_api_key": None, "llm_base_url": "http://localhost:11434/v1"}
        )
    )
    try:
        assert custom_default.timeout == 120
    finally:
        custom_default.close()

    custom_override = llm_service.LLMService(
        settings.model_copy(
            update={
                "groq_api_key": None,
                "llm_base_url": "http://localhost:11434/v1",
                "llm_timeout_seconds": 45,
            }
        )
    )
    try:
        assert custom_override.timeout == 45
    finally:
        custom_override.close()

    groq_svc = llm_service.LLMService(
        settings.model_copy(
            update={
                "llm_base_url": None,
                "groq_api_key": SecretStr("groq-key"),
                "llm_timeout_seconds": 90,
            }
        )
    )
    try:
        assert groq_svc.timeout == 15
    finally:
        groq_svc.close()


def test_groq_ignores_llm_api_key_and_llm_model_when_base_url_unset(settings):
    svc = llm_service.LLMService(
        settings.model_copy(
            update={
                "llm_base_url": None,
                "llm_api_key": SecretStr("should-be-ignored"),
                "llm_model": "should-be-ignored-model",
                "groq_api_key": None,
                "groq_model": "openai/gpt-oss-20b",
            }
        )
    )
    try:
        assert svc.is_configured is False
        assert svc.model == "openai/gpt-oss-20b"
    finally:
        svc.close()


def test_openai_compatible_brief_uses_ai_and_slow_brief_not_reclaimed(monkeypatch, settings):
    from datetime import UTC, datetime, timedelta
    from app.database import WorkspaceDatabase
    from app.services.brief_service import mark_brief_updating, reclaim_updating_brief

    note_text = "The buyer asked about SOC 2 compliance."

    def handler(request):
        body = json.loads(request.content)
        context = json.loads(body["messages"][1]["content"])
        quote = {"interaction_id": context["interactions"][0]["id"], "quote": note_text}
        return completion({
            "overview": [quote],
            "previous_concerns": [quote],
            "unresolved_objections": [],
            "recent_developments": [],
            "suggested_questions": [],
            "recommendations": [],
        })

    original_client = llm_service.httpx.Client
    monkeypatch.setattr(
        llm_service.httpx,
        "Client",
        lambda **kwargs: original_client(transport=httpx.MockTransport(handler), **kwargs),
    )
    configured = settings.model_copy(
        update={
            "groq_api_key": None,
            "llm_base_url": "http://localhost:11434/v1",
            "llm_api_key": None,
            "llm_model": "qwen3.5:4b",
        }
    )
    with workspace_client(configured) as client:
        deal_id = post_deal(client)["id"]
        note_id = post_note(client, deal_id, note_text)["id"]
        brief_resp = client.post(f"/api/deals/{deal_id}/briefing")
        assert brief_resp.status_code == 200, brief_resp.text
        assert brief_resp.json()["generation_mode"] == "ai"

        # A brief still running at 125s must NOT be reclaimed when custom LLM timeout is 120s
        from uuid import UUID
        ws_db = WorkspaceDatabase(client.app.state.database, UUID(int=1))
        assert mark_brief_updating(ws_db, UUID(deal_id)) is True
        now = datetime.now(UTC)
        assert (
            reclaim_updating_brief(
                ws_db,
                UUID(deal_id),
                timeout=client.app.state.llm.brief_updating_timeout,
                now=now + timedelta(seconds=125),
            )
            is False
        )
        assert (
            reclaim_updating_brief(
                ws_db,
                UUID(deal_id),
                timeout=client.app.state.llm.brief_updating_timeout,
                now=now + timedelta(seconds=185),
            )
            is True
        )


def test_llm_reasoning_effort_sent_only_for_custom_endpoint_when_set(monkeypatch, settings):
    sent_bodies = []

    def handler(request):
        body = json.loads(request.content)
        sent_bodies.append(body)
        context = json.loads(body["messages"][1]["content"])
        quote = {"interaction_id": context["interactions"][0]["id"], "quote": "Customer asked about pricing."}
        if body["response_format"]["json_schema"]["name"] == "BriefingOutput":
            return completion({
                "overview": [quote],
                "previous_concerns": [],
                "unresolved_objections": [],
                "recent_developments": [],
                "suggested_questions": [],
                "recommendations": [],
            })
        return completion({"quotes": [quote], "suggestions": []})

    original_client = llm_service.httpx.Client
    monkeypatch.setattr(
        llm_service.httpx,
        "Client",
        lambda **kwargs: original_client(transport=httpx.MockTransport(handler), **kwargs),
    )

    # Custom endpoint WITH llm_reasoning_effort="none"
    with_effort = settings.model_copy(
        update={
            "groq_api_key": None,
            "llm_base_url": "http://localhost:11434/v1",
            "llm_model": "qwen3.5:4b",
            "llm_reasoning_effort": "none",
        }
    )
    with workspace_client(with_effort) as client:
        deal_id = post_deal(client)["id"]
        post_note(client, deal_id, "Customer asked about pricing.")
        sent_bodies.clear()
        resp = client.post(f"/api/deals/{deal_id}/ask", json={"question": "What did they ask?"})
        assert resp.status_code == 200
        assert sent_bodies[0]["reasoning_effort"] == "none"

    # Custom endpoint WITHOUT llm_reasoning_effort
    without_effort = settings.model_copy(
        update={
            "groq_api_key": None,
            "llm_base_url": "http://localhost:11434/v1",
            "llm_model": "qwen3.5:4b",
            "llm_reasoning_effort": None,
        }
    )
    with workspace_client(without_effort) as client:
        deal_id = post_deal(client)["id"]
        post_note(client, deal_id, "Customer asked about pricing.")
        sent_bodies.clear()
        resp = client.post(f"/api/deals/{deal_id}/ask", json={"question": "What did they ask?"})
        assert resp.status_code == 200
        assert "reasoning_effort" not in sent_bodies[0]

    # Groq default ignores llm_reasoning_effort even when set
    groq_bodies = []

    def groq_handler(request):
        body = json.loads(request.content)
        groq_bodies.append(body)
        context = json.loads(body["messages"][1]["content"])
        quote = {"interaction_id": context["interactions"][0]["id"], "quote": "Customer asked about pricing."}
        if body["response_format"]["json_schema"]["name"] == "BriefingOutput":
            return completion({
                "overview": [quote],
                "previous_concerns": [],
                "unresolved_objections": [],
                "recent_developments": [],
                "suggested_questions": [],
                "recommendations": [],
            })
        return completion({"quotes": [quote], "suggestions": []})

    monkeypatch.setattr(llm_service.httpx, "Client", original_client)
    original_groq = llm_service.Groq
    monkeypatch.setattr(
        llm_service,
        "Groq",
        lambda **kwargs: original_groq(
            http_client=original_client(transport=httpx.MockTransport(groq_handler)), **kwargs
        ),
    )
    groq_cfg = settings.model_copy(
        update={
            "llm_base_url": None,
            "groq_api_key": SecretStr("test-groq-key"),
            "llm_reasoning_effort": "none",
        }
    )
    with workspace_client(groq_cfg) as client:
        deal_id = post_deal(client)["id"]
        post_note(client, deal_id, "Customer asked about pricing.")
        groq_bodies.clear()
        resp = client.post(f"/api/deals/{deal_id}/ask", json={"question": "What did they ask?"})
        assert resp.status_code == 200
        assert "reasoning_effort" not in groq_bodies[0]


def test_custom_llm_requires_llm_model_and_handles_malformed_choice(settings):
    missing_model = llm_service.LLMService(
        settings.model_copy(
            update={
                "groq_api_key": None,
                "llm_base_url": "http://localhost:11434/v1",
                "llm_model": None,
            }
        )
    )
    try:
        assert not missing_model.is_configured
        assert missing_model.model is None
    finally:
        missing_model.close()

    with workspace_client(settings.model_copy(update={
        "groq_api_key": None,
        "llm_base_url": "http://localhost:11434/v1",
        "llm_model": "qwen3.5:4b",
    })) as client:
        deal_id = post_deal(client)["id"]
        post_note(client, deal_id, "Customer: We need SOC2 before signing.", interaction_type="call")

        def malformed_handler(_request):
            return httpx.Response(200, json={"choices": [None]})

        svc = client.app.state.llm
        svc._http_client.close()
        svc._http_client = httpx.Client(transport=httpx.MockTransport(malformed_handler))
        res = client.post(f"/api/deals/{deal_id}/ask", json={"question": "What did they need?"})
        assert res.status_code == 502, res.text
