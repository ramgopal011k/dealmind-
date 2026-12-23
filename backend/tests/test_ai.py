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
        return completion({"quotes": [{"interaction_id": note_id, "quote": note_text}], "suggestions": []})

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
