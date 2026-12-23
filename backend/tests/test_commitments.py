from datetime import UTC, date, datetime
from uuid import UUID

import pytest
from conftest import TEST_WORKSPACE, add_workspace, post_deal, post_note, workspace_client

from app.auth import current_account
from app.backfill_signals import run_backfill
from app.database import WorkspaceDatabase
from app.schemas.account import Account
from app.services.commitment_service import extract_due_date, extract_interaction_commitments
from app.services.portfolio_service import list_deal_summaries
from app.schemas.interaction import Interaction
from app.schemas.contact import DealContact


OTHER_WORKSPACE = UUID(int=2)


# --- Due-date parsing (including Asia/Kolkata around midnight) ---


def test_due_date_parsing_explicit_and_yearless_nearest_future():
    ref_utc = datetime(2026, 5, 10, 10, 0, tzinfo=UTC)
    assert extract_due_date("I will send the proposal by 2026-05-20.", ref_utc, "UTC") == date(2026, 5, 20)
    assert extract_due_date("We will share pricing by 12 May.", ref_utc, "UTC") == date(2026, 5, 12)
    assert extract_due_date("They will send legal redlines by May 15.", ref_utc, "UTC") == date(2026, 5, 15)
    # Yearless date already passed this year picks next year (nearest future)
    assert extract_due_date("I will send renewal docs by 5 May.", ref_utc, "UTC") == date(2027, 5, 5)


def test_due_date_parsing_relative_and_same_day_weekday():
    # 2026-05-15 is a Friday
    friday_utc = datetime(2026, 5, 15, 9, 0, tzinfo=UTC)
    assert extract_due_date("I will send the deck today.", friday_utc, "UTC") == date(2026, 5, 15)
    assert extract_due_date("I will send the deck tomorrow.", friday_utc, "UTC") == date(2026, 5, 16)
    # Same-day weekday means today
    assert extract_due_date("I will send the deck by Friday.", friday_utc, "UTC") == date(2026, 5, 15)
    # "tomorrow EOD" must parse as tomorrow, not today
    assert extract_due_date("I will send the deck by tomorrow EOD.", friday_utc, "UTC") == date(2026, 5, 16)
    # End of week on Friday is today; on Monday (2026-05-11) it is Friday 2026-05-15
    assert extract_due_date("I will send the quote by end of week.", friday_utc, "UTC") == date(2026, 5, 15)
    monday_utc = datetime(2026, 5, 11, 9, 0, tzinfo=UTC)
    assert extract_due_date("I will send the quote by end of week.", monday_utc, "UTC") == date(2026, 5, 15)
    assert extract_due_date("They will sign by end of month.", monday_utc, "UTC") == date(2026, 5, 31)


def test_due_date_parsing_leaves_ambiguous_phrases_null():
    ref_utc = datetime(2026, 5, 11, 10, 0, tzinfo=UTC)
    for text in (
        "I will send the proposal soon.",
        "We will share the SOC 2 report ASAP.",
        "They will review next week.",
        "We will revisit later this quarter.",
        "I will send the updated pricing sheet.",
    ):
        assert extract_due_date(text, ref_utc, "UTC") is None, f"Expected None for: {text}"


def test_due_date_parsing_asia_kolkata_around_midnight():
    # 2026-05-10 20:00 UTC == 2026-05-11 01:30 IST (Monday)
    late_utc = datetime(2026, 5, 10, 20, 0, tzinfo=UTC)
    assert extract_due_date("I will send the deck today.", late_utc, "UTC") == date(2026, 5, 10)
    assert extract_due_date("I will send the deck today.", late_utc, "Asia/Kolkata") == date(2026, 5, 11)
    assert extract_due_date("I will follow up tomorrow.", late_utc, "UTC") == date(2026, 5, 11)
    assert extract_due_date("I will follow up tomorrow.", late_utc, "Asia/Kolkata") == date(2026, 5, 12)
    # In UTC it is Sunday May 10; in IST it is Monday May 11 -> "by Monday" is today (May 11)
    assert extract_due_date("We will share the contract by Monday.", late_utc, "Asia/Kolkata") == date(2026, 5, 11)


# --- Eval fixture documenting low recall on implied promises ---


IMPLIED_PROMISE_EVAL_FIXTURE = [
    "I'll look into that and circle back.",
    "Let me check with my team.",
    "Happy to see what we can do on pricing.",
    "We should probably get security involved.",
]


def test_eval_fixture_implied_promises_documented():
    now = datetime(2026, 5, 11, 10, 0, tzinfo=UTC)
    missed = []
    for text in IMPLIED_PROMISE_EVAL_FIXTURE:
        interaction = Interaction(
            id=UUID(int=999),
            deal_id=UUID(int=888),
            interaction_type="call",
            title="Discovery",
            content=text,
            timestamp=now,
            created_at=now,
            memory_sync_status="not_configured",
        )
        extracted = extract_interaction_commitments(interaction, workspace_timezone="UTC")
        if not extracted:
            missed.append(text)
    # Deterministic rules intentionally miss implied promises; captured here for future AI evals.
    assert len(missed) == len(IMPLIED_PROMISE_EVAL_FIXTURE)


def test_commitment_extraction_expanded_phrases_and_negation():
    now = datetime(2026, 5, 11, 10, 0, tzinfo=UTC)

    def extract(content: str):
        interaction = Interaction(
            id=UUID(int=777),
            deal_id=UUID(int=666),
            interaction_type="call",
            title="Call",
            content=content,
            timestamp=now,
            created_at=now,
            memory_sync_status="not_configured",
        )
        return extract_interaction_commitments(interaction, workspace_timezone="UTC")

    # Must detect as ours
    for phrase in (
        "we'll get you the revised pricing sheet by 2026-05-15.",
        "let me send the SOC 2 report today.",
        "we will definitely send the contract tomorrow.",
    ):
        found = extract(phrase)
        assert len(found) == 1, f"Expected 1 commitment for: {phrase}, got {found}"
        assert found[0].direction == "ours", f"Expected 'ours' for: {phrase}"

    # Must detect as theirs
    cfo = extract("the CFO will approve the budget by 2026-05-20.")
    assert len(cfo) == 1, f"Expected 1 commitment for CFO phrase, got {cfo}"
    assert cfo[0].direction == "theirs"

    # Must NOT count as theirs (or at all)
    assert extract("it will confirm the webhook delivery.") == []

    # Negation must stay ignored
    assert extract("I will not send the pricing sheet until legal signs off.") == []


# --- API extraction, PATCH, backfill preservation, overdue IST midnight ---


def test_extracts_ours_and_theirs_commitments_with_verbatim_quotes(client):
    deal = post_deal(client, company_name="Acme Corp")
    note = post_note(
        client,
        deal["id"],
        content=(
            "I will send the security questionnaire by 2026-05-12. "
            "Customer will share legal redlines by 2026-05-15. "
            "We will follow up soon on sandbox access."
        ),
        date="2026-05-10T10:00:00Z",
    )
    detail = client.get(f"/api/deals/{deal['id']}").json()
    commitments = detail["commitments"]
    assert len(commitments) == 3

    by_dir_quote = {(c["direction"], c["quote"]): c for c in commitments}
    ours_dated = by_dir_quote[("ours", "I will send the security questionnaire by 2026-05-12")]
    assert ours_dated["due_date"] == "2026-05-12"
    assert ours_dated["status"] == "open"
    assert ours_dated["source_interaction_id"] == note["id"]
    assert ours_dated["quote"] in note["content"]

    theirs_dated = by_dir_quote[("theirs", "Customer will share legal redlines by 2026-05-15")]
    assert theirs_dated["due_date"] == "2026-05-15"
    assert theirs_dated["status"] == "open"

    ours_vague = by_dir_quote[("ours", "We will follow up soon on sandbox access")]
    assert ours_vague["due_date"] is None


def test_patch_commitment_and_backfill_preserves_done_and_dismissed(client):
    deal = post_deal(client, company_name="Acme Corp")
    post_note(
        client,
        deal["id"],
        content=(
            "I will send the revised pricing sheet by 2026-05-12. "
            "They will send the signed MSA by 2026-05-14."
        ),
        date="2026-05-10T10:00:00Z",
    )
    commitments = client.get(f"/api/deals/{deal['id']}").json()["commitments"]
    assert len(commitments) == 2
    ours = next(c for c in commitments if c["direction"] == "ours")
    theirs = next(c for c in commitments if c["direction"] == "theirs")

    done_resp = client.patch(
        f"/api/deals/{deal['id']}/commitments/{ours['id']}",
        json={"status": "done"},
    )
    assert done_resp.status_code == 200
    assert done_resp.json()["status"] == "done"

    dismiss_resp = client.patch(
        f"/api/deals/{deal['id']}/commitments/{theirs['id']}",
        json={"status": "dismissed"},
    )
    assert dismiss_resp.status_code == 200
    assert dismiss_resp.json()["status"] == "dismissed"

    # Re-running backfill must be idempotent and preserve done / dismissed statuses
    run_backfill(client.app.state.database, workspace_id=TEST_WORKSPACE)
    run_backfill(client.app.state.database, workspace_id=TEST_WORKSPACE)
    after = client.get(f"/api/deals/{deal['id']}").json()["commitments"]
    statuses = {c["id"]: c["status"] for c in after}
    assert statuses[ours["id"]] == "done"
    assert statuses[theirs["id"]] == "dismissed"
    assert len(after) == 2


def _account(workspace_id: UUID, role: str = "owner") -> Account:
    return Account(
        id=UUID(int=100 + workspace_id.int),
        workspace_id=workspace_id,
        workspace_name="Test workspace",
        workspace_timezone="UTC",
        email="owner@test.example",
        full_name="Test Owner",
        role=role,
    )


def test_overdue_evaluation_in_asia_kolkata_around_midnight(settings):
    with workspace_client(settings, TEST_WORKSPACE) as client:
        client.app.dependency_overrides[current_account] = lambda: _account(TEST_WORKSPACE, "owner")
        # Set workspace timezone to Asia/Kolkata
        tz_resp = client.patch("/api/workspace/timezone", json={"timezone": "Asia/Kolkata"})
        assert tz_resp.status_code == 200
        assert tz_resp.json()["workspace_timezone"] == "Asia/Kolkata"

        deal = post_deal(client, company_name="Mumbai Fintech")
        # Interaction at 2026-05-10 20:00 UTC == 2026-05-11 01:30 IST
        post_note(
            client,
            deal["id"],
            content=(
                "I will send the updated order form today. "
                "Customer will share procurement contact today."
            ),
            date="2026-05-10T20:00:00Z",
        )
        detail = client.get(f"/api/deals/{deal['id']}").json()
        assert {c["due_date"] for c in detail["commitments"]} == {"2026-05-11"}

        ws_db = WorkspaceDatabase(client.app.state.database, TEST_WORKSPACE)

        # At 2026-05-11 18:29 UTC == 2026-05-11 23:59 IST -> NOT overdue yet
        before_midnight_ist = datetime(2026, 5, 11, 18, 29, tzinfo=UTC)
        s_before = list_deal_summaries(ws_db, now=before_midnight_ist)[0]
        assert s_before.overdue_ours_commitments == 0
        assert s_before.overdue_theirs_commitments == 0
        assert s_before.open_commitments == 2

        # At 2026-05-11 18:31 UTC == 2026-05-12 00:01 IST -> OVERDUE in IST (still May 11 in UTC!)
        after_midnight_ist = datetime(2026, 5, 11, 18, 31, tzinfo=UTC)
        s_after = list_deal_summaries(ws_db, now=after_midnight_ist)[0]
        assert s_after.overdue_ours_commitments == 1
        assert s_after.overdue_theirs_commitments == 1
        assert s_after.next_overdue_ours_label is not None
        assert s_after.next_overdue_theirs_label is not None

        # Switching timezone back to UTC at 2026-05-11 18:31 UTC -> NOT overdue in UTC yet
        client.patch("/api/workspace/timezone", json={"timezone": "UTC"})
        s_utc = list_deal_summaries(ws_db, now=after_midnight_ist)[0]
        assert s_utc.overdue_ours_commitments == 0
        assert s_utc.overdue_theirs_commitments == 0


def test_commitment_workspace_isolation_and_owner_validation(settings):
    add_workspace(settings, OTHER_WORKSPACE, "Other Co")
    with workspace_client(settings, TEST_WORKSPACE) as client, workspace_client(settings, OTHER_WORKSPACE) as other_client:
        deal_a = post_deal(client, company_name="Alpha")
        deal_b = post_deal(other_client, company_name="Beta")
        post_note(
            client,
            deal_a["id"],
            content="I will send the proposal by 2026-05-12.",
            date="2026-05-10T10:00:00Z",
        )
        commitment_a = client.get(f"/api/deals/{deal_a['id']}").json()["commitments"][0]
        contact_b = other_client.post(
            f"/api/deals/{deal_b['id']}/contacts",
            json={"name": "External Person", "email": "ext@beta.example"},
        ).json()

        # Cross-workspace PATCH returns 404
        cross = other_client.patch(
            f"/api/deals/{deal_a['id']}/commitments/{commitment_a['id']}",
            json={"status": "done"},
        )
        assert cross.status_code == 404

        # Cross-workspace contact_id on PATCH returns 422
        bad_contact = client.patch(
            f"/api/deals/{deal_a['id']}/commitments/{commitment_a['id']}",
            json={"contact_id": contact_b["id"]},
        )
        assert bad_contact.status_code == 422

        # Wrong deal_id in same workspace returns 404
        other_deal_a = post_deal(client, company_name="Alpha Two")
        wrong_deal = client.patch(
            f"/api/deals/{other_deal_a['id']}/commitments/{commitment_a['id']}",
            json={"status": "done"},
        )
        assert wrong_deal.status_code == 404

        # Other workspace cannot list workspace A's commitments
        assert other_client.get(f"/api/deals/{deal_b['id']}").json()["commitments"] == []


def test_workspace_timezone_role_gating_and_validation(settings):
    add_workspace(settings, OTHER_WORKSPACE, "Rep WS")
    with workspace_client(settings, TEST_WORKSPACE) as owner_client, workspace_client(settings, OTHER_WORKSPACE) as rep_client:
        owner_client.app.dependency_overrides[current_account] = lambda: _account(TEST_WORKSPACE, "owner")
        rep_client.app.dependency_overrides[current_account] = lambda: _account(OTHER_WORKSPACE, "rep")

        # Rep cannot update workspace timezone
        denied = rep_client.patch("/api/workspace/timezone", json={"timezone": "Asia/Kolkata"})
        assert denied.status_code == 403

        # Invalid IANA timezone returns 422
        bad = owner_client.patch("/api/workspace/timezone", json={"timezone": "Mars/Olympus"})
        assert bad.status_code == 422


# --- Speaker-aware direction, sentence splitting, and scoped detail context ---


def test_speaker_aware_direction_for_linked_contact_member_and_unrecognized():
    now = datetime(2026, 5, 11, 10, 0, tzinfo=UTC)
    priya = DealContact(
        id=UUID(int=501),
        workspace_id=TEST_WORKSPACE,
        name="Priya Nair",
        normalized_name="priya nair",
        email="priya@acme.example",
        company_name="Acme Corp",
        role="champion",
        created_at=now,
        updated_at=now,
        linked_at=now,
    )

    def extract(content: str, contacts=None, members=None):
        interaction = Interaction(
            id=UUID(int=901),
            deal_id=UUID(int=902),
            interaction_type="call",
            title="Sync",
            content=content,
            timestamp=now,
            created_at=now,
            memory_sync_status="not_configured",
        )
        return extract_interaction_commitments(
            interaction,
            workspace_timezone="UTC",
            deal_contacts=contacts,
            workspace_member_names=members,
        )

    # Linked contact saying "I will" -> theirs
    found_contact = extract(
        "Priya: I will send the redlines by 2026-05-15.",
        contacts=[priya],
        members=["Test Owner"],
    )
    assert len(found_contact) == 1
    assert found_contact[0].direction == "theirs"

    # Linked contact with parenthetical label -> theirs
    found_paren = extract(
        "Priya (customer): I will send the security review by 2026-05-16.",
        contacts=[priya],
        members=["Test Owner"],
    )
    assert len(found_paren) == 1
    assert found_paren[0].direction == "theirs"

    # Workspace member saying "I will" / "We will" -> ours
    found_member = extract(
        "Test Owner: I will send the updated proposal tomorrow.",
        contacts=[priya],
        members=["Test Owner"],
    )
    assert len(found_member) == 1
    assert found_member[0].direction == "ours"

    # No speaker label -> ours
    found_no_label = extract(
        "We will share pricing tomorrow.",
        contacts=[priya],
        members=["Test Owner"],
    )
    assert len(found_no_label) == 1
    assert found_no_label[0].direction == "ours"

    # Unrecognized non-generic speaker name -> theirs
    found_unknown = extract(
        "Alex: I will send the deck tomorrow.",
        contacts=[priya],
        members=["Test Owner"],
    )
    assert len(found_unknown) == 1
    assert found_unknown[0].direction == "theirs"

    # Labels tagged (customer), (client), or (prospect) -> theirs (even if unrecognized/generic)
    for tagged in (
        "Jordan (customer): I will send the questionnaire tomorrow.",
        "Speaker 1 (client): We will share the budget tomorrow.",
        "Sam (prospect): I will review the MSA tomorrow.",
    ):
        found_tagged = extract(tagged, contacts=[priya], members=["Test Owner"])
        assert len(found_tagged) == 1, f"Expected 1 for {tagged}"
        assert found_tagged[0].direction == "theirs", f"Expected theirs for {tagged}"

    # Generic "Note:" stays ours
    found_note = extract(
        "Note: I will send the recap tomorrow.",
        contacts=[priya],
        members=["Test Owner"],
    )
    assert len(found_note) == 1
    assert found_note[0].direction == "ours"


def test_external_role_labels_customer_client_prospect_are_theirs():
    now = datetime(2026, 5, 11, 10, 0, tzinfo=UTC)
    for content, expected_quote in (
        ("Customer: I will send the redlines tomorrow.", "Customer: I will send the redlines tomorrow"),
        ("Client: We will approve the budget by 2026-05-20.", "Client: We will approve the budget by 2026-05-20"),
        ("Prospect: I will share the security questionnaire tomorrow.", "Prospect: I will share the security questionnaire tomorrow"),
        ("Customer: Thanks. I will send the MSA tomorrow.", "I will send the MSA tomorrow"),
    ):
        interaction = Interaction(
            id=UUID(int=910),
            deal_id=UUID(int=911),
            interaction_type="call",
            title="Role label",
            content=content,
            timestamp=now,
            created_at=now,
            memory_sync_status="not_configured",
        )
        found = extract_interaction_commitments(interaction, workspace_timezone="UTC")
        assert len(found) == 1, f"Expected 1 for {content}"
        assert found[0].direction == "theirs", f"Expected theirs for {content}"
        assert found[0].quote == expected_quote


def test_speaker_label_applies_across_sentences_in_turn():
    now = datetime(2026, 5, 11, 10, 0, tzinfo=UTC)
    priya = DealContact(
        id=UUID(int=502),
        workspace_id=TEST_WORKSPACE,
        name="Priya Sharma",
        normalized_name="priya sharma",
        email="priya@acme.example",
        company_name="Acme Corp",
        role="champion",
        created_at=now,
        updated_at=now,
        linked_at=now,
    )
    interaction = Interaction(
        id=UUID(int=907),
        deal_id=UUID(int=908),
        interaction_type="call",
        title="Turn tracking",
        content=(
            "Priya Sharma: Thanks. I will send the contract by 2026-05-15. "
            "Test Owner: Got it. I will share the deck by 2026-05-12."
        ),
        timestamp=now,
        created_at=now,
        memory_sync_status="not_configured",
    )
    found = extract_interaction_commitments(
        interaction,
        workspace_timezone="UTC",
        deal_contacts=[priya],
        workspace_member_names=["Test Owner"],
    )
    assert len(found) == 2
    by_quote = {c.quote: c.direction for c in found}
    assert by_quote["I will send the contract by 2026-05-15"] == "theirs"
    assert by_quote["I will share the deck by 2026-05-12"] == "ours"


def test_commitment_fingerprint_ignores_direction_and_backfill_preserves_status(client):
    deal = post_deal(client, company_name="Acme Corp")
    post_note(
        client,
        deal["id"],
        content="Priya Nair: I will send the contract by 2026-05-15.",
        date="2026-05-10T10:00:00Z",
    )
    initial = client.get(f"/api/deals/{deal['id']}").json()["commitments"]
    assert len(initial) == 1
    first = initial[0]

    # Mark commitment done before linking contact and re-running backfill
    patch_resp = client.patch(
        f"/api/deals/{deal['id']}/commitments/{first['id']}",
        json={"status": "done"},
    )
    assert patch_resp.status_code == 200

    # Link contact and re-run backfill — must NOT create a duplicate and must keep status=done
    client.post(
        f"/api/deals/{deal['id']}/contacts",
        json={"name": "Priya Nair", "email": "priya@acme.example"},
    )
    run_backfill(client.app.state.database, workspace_id=TEST_WORKSPACE)
    after = client.get(f"/api/deals/{deal['id']}").json()["commitments"]
    assert len(after) == 1
    assert after[0]["id"] == first["id"]
    assert after[0]["status"] == "done"

    # Also verify fingerprint is direction-independent when calling the helper directly
    from app.services.commitment_service import commitment_fingerprint

    now = datetime(2026, 5, 11, 10, 0, tzinfo=UTC)
    db = client.app.state.database
    with db.engine.connect() as connection:
        row_fp = connection.scalar(
            __import__("sqlalchemy").select(db.commitments.c.fingerprint).where(
                db.commitments.c.id == UUID(first["id"])
            )
        )
    assert row_fp == commitment_fingerprint("I will send the contract by 2026-05-15") or row_fp == commitment_fingerprint("Priya Nair: I will send the contract by 2026-05-15")


def test_speaker_aware_direction_end_to_end_via_api(client):
    db = client.app.state.database
    with db.engine.begin() as connection:
        connection.execute(
            db.profiles.insert().values(
                id=UUID(int=9991),
                workspace_id=TEST_WORKSPACE,
                email="owner@test.example",
                full_name="Test Owner",
                role="owner",
                active=True,
                created_at=datetime.now(UTC),
            )
        )
    deal = post_deal(client, company_name="Acme Corp")
    client.post(
        f"/api/deals/{deal['id']}/contacts",
        json={"name": "Priya Nair", "email": "priya@acme.example"},
    )
    post_note(
        client,
        deal["id"],
        content=(
            "Priya (customer): I will send the signed MSA by 2026-05-15.\n"
            "Test Owner: I will share the SOC 2 report by 2026-05-12."
        ),
        date="2026-05-10T10:00:00Z",
    )
    commitments = client.get(f"/api/deals/{deal['id']}").json()["commitments"]
    assert len(commitments) == 2
    by_dir = {c["direction"]: c for c in commitments}
    assert set(by_dir.keys()) == {"ours", "theirs"}
    assert "signed MSA" in by_dir["theirs"]["quote"]
    assert "SOC 2 report" in by_dir["ours"]["quote"]


def test_sentence_splitting_preserves_times_decimals_and_versions():
    now = datetime(2026, 5, 11, 10, 0, tzinfo=UTC)
    interaction = Interaction(
        id=UUID(int=903),
        deal_id=UUID(int=904),
        interaction_type="call",
        title="Release sync",
        content=(
            "We will send v2.1 at 5.30 tomorrow. "
            "They will approve the $12.50 rate by 2026-05-20."
        ),
        timestamp=now,
        created_at=now,
        memory_sync_status="not_configured",
    )
    found = extract_interaction_commitments(interaction, workspace_timezone="UTC")
    assert len(found) == 2
    quotes = {c.quote for c in found}
    assert "We will send v2.1 at 5.30 tomorrow" in quotes
    assert "They will approve the $12.50 rate by 2026-05-20" in quotes


def test_commitment_detail_contains_sentence_and_nearby_context_not_whole_interaction():
    now = datetime(2026, 5, 11, 10, 0, tzinfo=UTC)
    content = (
        "FAR_BEFORE_MARKER opening pleasantries. "
        "Earlier topic about onboarding. "
        "We discussed timelines briefly. "
        "I will send the revised pricing sheet by 2026-05-15. "
        "Customer asked about annual billing. "
        "Then we talked about Q4 plans. "
        "FAR_AFTER_MARKER closing remarks."
    )
    interaction = Interaction(
        id=UUID(int=905),
        deal_id=UUID(int=906),
        interaction_type="call",
        title="Long call",
        content=content,
        timestamp=now,
        created_at=now,
        memory_sync_status="not_configured",
    )
    found = extract_interaction_commitments(interaction, workspace_timezone="UTC")
    assert len(found) == 1
    detail = found[0].detail
    assert "I will send the revised pricing sheet by 2026-05-15" in detail
    assert "We discussed timelines briefly" in detail
    assert "Customer asked about annual billing" in detail
    assert "FAR_BEFORE_MARKER" not in detail
    assert "FAR_AFTER_MARKER" not in detail
    assert len(detail) < len(content)
