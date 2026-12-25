from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from conftest import TEST_WORKSPACE, add_workspace, post_deal, post_note, workspace_client

from app.services.transcript_service import MAX_TRANSCRIPT_BYTES, parse_transcript


OTHER_WORKSPACE = UUID(int=2)


# --- Unit tests for transcript parsing ---


def test_parse_vtt_preserves_speaker_labels_and_strips_headers():
    raw = """WEBVTT

NOTE internal recording note

00:00:01.000 --> 00:00:04.000
<v Priya Sharma>Security review is still pending.</v>

00:00:05.000 --> 00:00:08.500
<v Rhea Kapoor>I will send the SOC 2 report by 2026-05-12.</v>
"""
    parsed = parse_transcript(raw, filename="discovery.vtt")
    assert "WEBVTT" not in parsed
    assert "-->" not in parsed
    assert "NOTE internal" not in parsed
    assert "Priya Sharma: Security review is still pending." in parsed
    assert "Rhea Kapoor: I will send the SOC 2 report by 2026-05-12." in parsed


def test_parse_srt_preserves_speaker_labels_and_strips_cue_numbers():
    raw = """1
00:00:01,000 --> 00:00:03,500
Alice: We need data residency in India.

2
00:00:04,000 --> 00:00:07,000
Bob: I will share the residency memo tomorrow.
"""
    parsed = parse_transcript(raw, filename="call.srt")
    assert "-->" not in parsed
    assert "\n1\n" not in f"\n{parsed}\n"
    assert "Alice: We need data residency in India." in parsed
    assert "Bob: I will share the residency memo tomorrow." in parsed


def test_parse_txt_and_md_preserves_speaker_labels():
    raw = "# Discovery Call\n\nAlice: Budget is approved.\nBob: Great, I will send the proposal today.\n"
    parsed_txt = parse_transcript(raw, filename="notes.txt")
    parsed_md = parse_transcript(raw, filename="notes.md")
    assert "Alice: Budget is approved." in parsed_txt
    assert "Bob: Great, I will send the proposal today." in parsed_txt
    assert "Alice: Budget is approved." in parsed_md


# --- API tests: upload/paste, 256 KB limit, extension checks ---


def test_upload_vtt_transcript_saves_parsed_text_and_extracts_records(client):
    deal = post_deal(client, company_name="Acme Corp")
    vtt = """WEBVTT

00:00:01.000 --> 00:00:04.000
<v Priya Sharma>Security review is still pending.</v>

00:00:05.000 --> 00:00:09.000
<v Rhea Kapoor>I will send the SOC 2 report by 2026-05-12.</v>
"""
    resp = client.post(
        f"/api/deals/{deal['id']}/transcripts",
        files={"file": ("discovery.vtt", vtt.encode("utf-8"), "text/vtt")},
        data={"interaction_type": "call", "title": "Security discovery call"},
    )
    assert resp.status_code == 201, resp.text
    saved = resp.json()
    assert saved["interaction_type"] == "call"
    assert "WEBVTT" not in saved["content"]
    assert "-->" not in saved["content"]
    assert "Priya Sharma: Security review is still pending." in saved["content"]
    assert "Rhea Kapoor: I will send the SOC 2 report by 2026-05-12." in saved["content"]

    detail = client.get(f"/api/deals/{deal['id']}").json()
    assert len(detail["concerns"]) >= 1
    assert len(detail["commitments"]) == 1
    assert detail["commitments"][0]["due_date"] == "2026-05-12"


def test_rejects_transcript_over_256kb_upload_and_paste(client):
    deal = post_deal(client, company_name="Big Transcript Co")
    oversized_bytes = b"Alice: " + (b"x" * MAX_TRANSCRIPT_BYTES)
    assert len(oversized_bytes) > MAX_TRANSCRIPT_BYTES

    upload_resp = client.post(
        f"/api/deals/{deal['id']}/transcripts",
        files={"file": ("huge.txt", oversized_bytes, "text/plain")},
        data={"interaction_type": "call"},
    )
    assert upload_resp.status_code == 413

    paste_resp = client.post(
        f"/api/deals/{deal['id']}/transcripts",
        json={
            "interaction_type": "meeting",
            "title": "Huge meeting",
            "content": oversized_bytes.decode("utf-8"),
            "filename": "huge.txt",
        },
    )
    assert paste_resp.status_code == 413


def test_rejects_unsupported_transcript_extension(client):
    deal = post_deal(client, company_name="Acme")
    resp = client.post(
        f"/api/deals/{deal['id']}/transcripts",
        files={"file": ("call.pdf", b"%PDF-1.4 fake", "application/pdf")},
        data={"interaction_type": "call"},
    )
    assert resp.status_code == 422


def test_rejects_empty_transcript_after_stripping_headers(client):
    deal = post_deal(client, company_name="Acme")
    vtt_only_headers = "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n\n"
    resp = client.post(
        f"/api/deals/{deal['id']}/transcripts",
        files={"file": ("empty.vtt", vtt_only_headers.encode("utf-8"), "text/vtt")},
        data={"interaction_type": "call"},
    )
    assert resp.status_code == 422


# --- What Changed diff (strictly from persisted records) ---


def test_what_changed_diff_first_meeting_empty_baseline(client):
    deal = post_deal(client, company_name="Fresh Co")
    diff = client.get(f"/api/deals/{deal['id']}/diff")
    assert diff.status_code == 200
    body = diff.json()
    assert body["has_baseline"] is False
    assert body["anchor_type"] == "none"
    assert "First meeting" in body["message"]
    assert body["new_interactions"] == []
    assert body["deal_changes"] == []


def test_what_changed_diff_from_previous_meeting_and_stored_records(client):
    deal = post_deal(client, company_name="Repeat Co", stage="Discovery", deal_value=100000)
    t0 = datetime(2026, 5, 1, 10, 0, tzinfo=UTC)
    t1 = t0 + timedelta(days=3)

    # First meeting
    m1 = post_note(
        client,
        deal["id"],
        content="Security review is still pending. I will send the deck by 2026-05-05.",
        type="meeting",
        date=t0.isoformat(),
    )
    # Second meeting + deal change + commitment done + signal resolved
    m2 = post_note(
        client,
        deal["id"],
        content="Approval is blocked on legal review. Customer will share redlines by 2026-05-10.",
        type="call",
        date=t1.isoformat(),
    )
    client.patch(f"/api/deals/{deal['id']}", json={"stage": "Proposal", "deal_value": 150000})

    detail = client.get(f"/api/deals/{deal['id']}").json()
    assert len(detail["concerns"]) >= 1
    assert len(detail["commitments"]) >= 1
    concern_id = detail["concerns"][0]["id"]
    client.patch(f"/api/deals/{deal['id']}/concerns/{concern_id}", json={"status": "resolved"})
    c1 = next(c for c in detail["commitments"] if c["direction"] == "ours")
    client.patch(f"/api/deals/{deal['id']}/commitments/{c1['id']}", json={"status": "done"})

    diff_resp = client.get(f"/api/deals/{deal['id']}/diff")
    assert diff_resp.status_code == 200
    diff = diff_resp.json()
    assert diff["has_baseline"] is True
    assert diff["anchor_type"] == "previous_meeting"
    assert diff["anchor_interaction_id"] == m1["id"]

    new_ids = {item["id"] for item in diff["new_interactions"]}
    assert m2["id"] in new_ids
    assert m1["id"] not in new_ids

    changed_fields = {item["field"] for item in diff["deal_changes"]}
    assert "stage" in changed_fields
    assert "deal_value" in changed_fields

    assert any(item["id"] == concern_id for item in diff["resolved_concerns"])
    assert any(item["id"] == c1["id"] for item in diff["completed_commitments"])
    assert len(diff["opened_objections"]) >= 1


def test_what_changed_diff_workspace_isolation(settings):
    add_workspace(settings, OTHER_WORKSPACE, "Other WS")
    with workspace_client(settings, TEST_WORKSPACE) as client, workspace_client(settings, OTHER_WORKSPACE) as other:
        deal = post_deal(client, company_name="Private Co")
        assert other.get(f"/api/deals/{deal['id']}/diff").status_code == 404
        resp = other.post(
            f"/api/deals/{deal['id']}/transcripts",
            files={"file": ("call.txt", b"Alice: Hello", "text/plain")},
            data={"interaction_type": "call"},
        )
        assert resp.status_code == 404


def test_upload_transcript_over_10000_chars_succeeds_while_typed_note_keeps_10000_limit(client):
    deal = post_deal(client, company_name="Long Transcript Co")
    line = "Alice: Discussing onboarding timeline and rollout checklist details."
    content = "\n".join([line] * 250)  # ~17,000 chars > 10,000 limit
    assert len(content) > 10_000
    assert len(content.encode("utf-8")) < MAX_TRANSCRIPT_BYTES

    # Typed manual note still enforces the 10,000-character limit
    note_resp = client.post(
        f"/api/deals/{deal['id']}/notes",
        json={"interaction_type": "note", "title": "Manual note", "content": content},
    )
    assert note_resp.status_code == 422

    # Transcript upload succeeds up to 256 KB
    tr_resp = client.post(
        f"/api/deals/{deal['id']}/transcripts",
        files={"file": ("long_call.txt", content.encode("utf-8"), "text/plain")},
        data={"interaction_type": "call", "title": "Long discovery call"},
    )
    assert tr_resp.status_code == 201, tr_resp.text
    assert tr_resp.json()["content"] == content


def test_end_to_end_60kb_plus_transcript_all_surfaces_work(client, monkeypatch):
    from app.schemas.ai import Answer

    deal = post_deal(client, company_name="Enterprise Co", stage="Discovery", deal_value=200000)
    filler = "Routine discussion about calendar slots, sandbox logins, and slide formatting."
    concern_line = "Security review is still pending before rollout."
    commitment_line = "Customer: I will send the signed MSA by 2026-05-20."
    transcript = "\n".join([filler] * 420 + [concern_line, commitment_line] + [filler] * 420)
    assert len(transcript.encode("utf-8")) > 60_000
    assert len(transcript.encode("utf-8")) < MAX_TRANSCRIPT_BYTES

    upload_resp = client.post(
        f"/api/deals/{deal['id']}/transcripts",
        files={"file": ("enterprise.txt", transcript.encode("utf-8"), "text/plain")},
        data={"interaction_type": "call", "title": "Enterprise discovery"},
    )
    assert upload_resp.status_code == 201, upload_resp.text
    tr_id = upload_resp.json()["id"]

    # Deal page
    detail_resp = client.get(f"/api/deals/{deal['id']}")
    assert detail_resp.status_code == 200
    detail = detail_resp.json()
    assert any(i["id"] == tr_id for i in detail["interactions"])
    assert len(detail["concerns"]) >= 1
    assert any(
        c["direction"] == "theirs" and "signed MSA" in c["quote"]
        for c in detail["commitments"]
    )

    # Deal list
    list_resp = client.get("/api/deals")
    assert list_resp.status_code == 200
    assert any(d["id"] == deal["id"] for d in list_resp.json())

    # Today / dashboard (must send a short excerpt, not the full transcript)
    dash_resp = client.get("/api/dashboard")
    assert dash_resp.status_code == 200
    dash_interactions = dash_resp.json()["interactions"]
    dash_tr = next(i for i in dash_interactions if i["id"] == tr_id)
    assert len(dash_tr["content"]) < 500
    assert len(dash_tr["content"]) < len(transcript)

    # Intelligence (must also send a short excerpt, not the full transcript)
    intel_resp = client.get("/api/intelligence")
    assert intel_resp.status_code == 200
    intel_tr = next(i for i in intel_resp.json()["interactions"] if i["id"] == tr_id)
    assert len(intel_tr["content"]) < 500
    assert len(intel_tr["content"]) < len(transcript)

    # What Changed diff
    diff_resp = client.get(f"/api/deals/{deal['id']}/diff")
    assert diff_resp.status_code == 200

    # Brief (generate + fetch)
    gen_brief = client.post(f"/api/deals/{deal['id']}/briefing")
    assert gen_brief.status_code == 200
    get_brief = client.get(f"/api/deals/{deal['id']}/brief")
    assert get_brief.status_code == 200

    # Ask (receives excerpted history <= 60,000 bytes with relevant quote verbatim)
    def fake_answer(d, history, _question):
        total_bytes = sum(len(r.content.encode("utf-8")) for r in history)
        assert total_bytes <= 60_000
        assert any(commitment_line in r.content for r in history)
        return Answer(deal_id=d.id, supporting_interaction_ids=[tr_id])

    monkeypatch.setattr(client.app.state.llm, "answer", fake_answer)
    ask_resp = client.post(
        f"/api/deals/{deal['id']}/ask",
        json={"question": "When will the customer send the signed MSA?"},
    )
    assert ask_resp.status_code == 200
