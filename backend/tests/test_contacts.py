from uuid import UUID, uuid4

from conftest import TEST_WORKSPACE, add_workspace, post_deal, post_note, workspace_client


OTHER_WORKSPACE = UUID(int=2)


def test_create_and_link_contact_across_multiple_deals_without_duplication(client):
    deal_one = post_deal(client, company_name="Acme Corp")
    deal_two = post_deal(client, company_name="Acme Europe")

    # Create contact on deal one with mixed-case email
    created = client.post(
        f"/api/deals/{deal_one['id']}/contacts",
        json={
            "name": "Priya Sharma",
            "email": "  Priya.Sharma@ACME.example ",
            "title": "VP Security",
            "role": "Security Lead",
        },
    )
    assert created.status_code == 201, created.text
    contact_one = created.json()
    assert contact_one["name"] == "Priya Sharma"
    assert contact_one["email"] == "priya.sharma@acme.example"
    assert contact_one["company_name"] == "Acme Corp"
    assert contact_one["role"] == "Security Lead"

    # Link same stakeholder to deal two by lowercased email -> no duplicate contact created
    linked = client.post(
        f"/api/deals/{deal_two['id']}/contacts",
        json={
            "name": "P. Sharma",
            "email": "priya.sharma@acme.example",
            "role": "Executive Reviewer",
        },
    )
    assert linked.status_code == 201, linked.text
    contact_two = linked.json()
    assert contact_two["id"] == contact_one["id"]
    assert contact_two["role"] == "Executive Reviewer"

    # Only one contact row exists in workspace
    all_contacts = client.get("/api/contacts")
    assert all_contacts.status_code == 200
    assert [c["id"] for c in all_contacts.json()] == [contact_one["id"]]

    # Both deals list the same contact
    d1_contacts = client.get(f"/api/deals/{deal_one['id']}/contacts").json()
    d2_contacts = client.get(f"/api/deals/{deal_two['id']}/contacts").json()
    assert [c["id"] for c in d1_contacts] == [contact_one["id"]]
    assert [c["id"] for c in d2_contacts] == [contact_one["id"]]


def test_deduplicates_by_normalized_name_and_company_when_email_absent(client):
    deal_acme = post_deal(client, company_name="Acme Corp")
    deal_globex = post_deal(client, company_name="Globex Inc")

    first = client.post(
        f"/api/deals/{deal_acme['id']}/contacts",
        json={"name": "  Sandeep   Rao  "},
    )
    assert first.status_code == 201
    first_id = first.json()["id"]

    # Same normalized name + same company -> deduplicates
    second = client.post(
        f"/api/deals/{deal_acme['id']}/contacts",
        json={"name": "sandeep rao", "company_name": "acme corp"},
    )
    assert second.status_code == 201
    assert second.json()["id"] == first_id

    # Same name + DIFFERENT company -> NOT auto-merged
    third = client.post(
        f"/api/deals/{deal_globex['id']}/contacts",
        json={"name": "Sandeep Rao"},
    )
    assert third.status_code == 201
    assert third.json()["id"] != first_id

    contacts = client.get("/api/contacts").json()
    assert len(contacts) == 2


def test_patch_contact_and_unlink_preserves_contact_row(client):
    deal = post_deal(client, company_name="Acme Corp")
    other_deal = post_deal(client, company_name="Acme Renewal")

    c1 = client.post(
        f"/api/deals/{deal['id']}/contacts",
        json={"name": "Nikhil Shetty", "email": "nikhil@acme.example"},
    ).json()
    c2 = client.post(
        f"/api/deals/{deal['id']}/contacts",
        json={"name": "Meera Iyer", "email": "meera@acme.example"},
    ).json()

    # Manual link by contact_id works across deals
    relinked = client.post(
        f"/api/deals/{other_deal['id']}/contacts",
        json={"contact_id": c1["id"], "role": "Procurement"},
    )
    assert relinked.status_code == 201
    assert relinked.json()["id"] == c1["id"]

    # Edit contact
    patched = client.patch(
        f"/api/contacts/{c1['id']}",
        json={"title": "Head of Procurement", "phone": "+91-98000-00001"},
    )
    assert patched.status_code == 200
    assert patched.json()["title"] == "Head of Procurement"
    assert patched.json()["phone"] == "+91-98000-00001"

    # Updating email to another contact's email returns 409 Conflict
    conflict = client.patch(
        f"/api/contacts/{c1['id']}",
        json={"email": "MEERA@ACME.EXAMPLE"},
    )
    assert conflict.status_code == 409

    # Unlinking from deal removes only the join row, never deletes the contact
    unlink = client.delete(f"/api/deals/{deal['id']}/contacts/{c1['id']}")
    assert unlink.status_code == 204

    assert [c["id"] for c in client.get(f"/api/deals/{deal['id']}/contacts").json()] == [c2["id"]]
    assert [c["id"] for c in client.get(f"/api/deals/{other_deal['id']}/contacts").json()] == [c1["id"]]
    assert {c["id"] for c in client.get("/api/contacts").json()} == {c1["id"], c2["id"]}


def test_contacts_are_isolated_across_workspaces(settings):
    add_workspace(settings, OTHER_WORKSPACE, "Other workspace")
    with workspace_client(settings, TEST_WORKSPACE) as ws1, workspace_client(
        settings, OTHER_WORKSPACE
    ) as ws2:
        deal1 = post_deal(ws1, company_name="Acme")
        deal2 = post_deal(ws2, company_name="Acme")

        c1 = ws1.post(
            f"/api/deals/{deal1['id']}/contacts",
            json={"name": "Priya Sharma", "email": "priya@acme.example"},
        ).json()

        # Other workspace cannot see, edit, link, or unlink ws1's contact
        assert ws2.get("/api/contacts").json() == []
        assert ws2.patch(f"/api/contacts/{c1['id']}", json={"title": "Hacked"}).status_code == 404
        assert ws2.post(
            f"/api/deals/{deal2['id']}/contacts", json={"contact_id": c1["id"]}
        ).status_code == 404
        assert ws2.delete(f"/api/deals/{deal1['id']}/contacts/{c1['id']}").status_code == 404

        # Same email in ws2 creates a separate isolated contact
        c2 = ws2.post(
            f"/api/deals/{deal2['id']}/contacts",
            json={"name": "Priya Sharma", "email": "priya@acme.example"},
        )
        assert c2.status_code == 201
        assert c2.json()["id"] != c1["id"]


def test_speaker_attribution_on_quotes_and_unrecognized_speakers(client):
    deal = post_deal(client, company_name="Acme")
    note = post_note(
        client,
        deal["id"],
        (
            "Priya Sharma: Security review is blocked until SOC 2 arrives.\n"
            "Speaker 1: Thanks, we will send it.\n"
            "Host: Moving to budget.\n"
            "Rohan Kulkarni: Procurement concerns remain around termination terms.\n"
        ),
        type="call",
    )

    # Before any contact is linked, quotes have NO attribution and real speakers are surfaced.
    detail_before = client.get(f"/api/deals/{deal['id']}").json()
    assert detail_before["contacts"] == []
    assert "Priya Sharma" in detail_before["unrecognized_speakers"]
    assert "Rohan Kulkarni" in detail_before["unrecognized_speakers"]
    # Generic speaker labels are ignored.
    assert "Speaker 1" not in detail_before["unrecognized_speakers"]
    assert "Host" not in detail_before["unrecognized_speakers"]
    for obj in detail_before["objections"]:
        assert obj["contact_id"] is None
        assert obj["contact_name"] is None

    # Link Priya Sharma ONLY (not Rohan Kulkarni).
    priya = client.post(
        f"/api/deals/{deal['id']}/contacts",
        json={"name": "Priya Sharma", "email": "priya@acme.example"},
    ).json()

    detail_after = client.get(f"/api/deals/{deal['id']}").json()
    assert [c["id"] for c in detail_after["contacts"]] == [priya["id"]]
    assert "Priya Sharma" not in detail_after["unrecognized_speakers"]
    assert "Rohan Kulkarni" in detail_after["unrecognized_speakers"]

    # Priya's objection quote is attributed to Priya; Rohan's concern stays unattributed.
    objections = detail_after["objections"]
    assert len(objections) >= 1
    priya_obj = next(o for o in objections if "Security review" in o["quote"])
    assert priya_obj["contact_id"] == priya["id"]
    assert priya_obj["contact_name"] == "Priya Sharma"

    concerns = detail_after["concerns"]
    rohan_concern = next(c for c in concerns if "Procurement concerns" in c["quote"])
    assert rohan_concern["contact_id"] is None
    assert rohan_concern["contact_name"] is None

    # Brief references also carry speaker attribution for Priya's quote.
    brief = client.get(f"/api/deals/{deal['id']}/brief").json()
    refs = [r for r in brief["references"] if r["interaction_id"] == note["id"]]
    assert len(refs) == 1
    assert refs[0]["contact_id"] == priya["id"]
    assert refs[0]["contact_name"] == "Priya Sharma"


def test_speaker_attribution_never_guesses_ambiguous_first_names(client):
    deal = post_deal(client, company_name="Acme")
    post_note(
        client,
        deal["id"],
        "Priya said the security review is blocked until Friday.",
        type="meeting",
    )
    client.post(
        f"/api/deals/{deal['id']}/contacts",
        json={"name": "Priya Sharma", "email": "priya.s@acme.example"},
    )
    client.post(
        f"/api/deals/{deal['id']}/contacts",
        json={"name": "Priya Nair", "email": "priya.n@acme.example"},
    )

    detail = client.get(f"/api/deals/{deal['id']}").json()
    for obj in detail["objections"]:
        assert obj["contact_id"] is None
        assert obj["contact_name"] is None
