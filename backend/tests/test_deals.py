from uuid import uuid4

from conftest import DEAL_INPUT, post_deal, post_note, workspace_client


def test_health_and_cors(client):
    assert client.get("/api/health").json() == {"status": "ok", "service": "DealMind API"}
    headers = {
        "Origin": "http://localhost:5173",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Content-Type",
    }
    response = client.options("/api/deals", headers=headers)
    assert response.headers["access-control-allow-origin"] == headers["Origin"]
    response = client.options("/api/deals", headers={**headers, "Origin": "https://other.test"})
    assert "access-control-allow-origin" not in response.headers


def test_deals_and_notes_persist_across_app_startup(settings):
    with workspace_client(settings) as client:
        assert client.get("/api/deals").json() == []
        deal = post_deal(client)
        other_deal = post_deal(client, company_name="Other customer")
        first = post_note(
            client, deal["id"], "The buyer asked about security.", interaction_type="call"
        )
        second = post_note(client, deal["id"], "Purchase postponed until the security review.")
        post_note(client, other_deal["id"], "Separate customer record.")

    with workspace_client(settings) as client:
        summaries = client.get("/api/deals").json()
        assert [item["id"] for item in summaries] == [other_deal["id"], deal["id"]]
        assert summaries[1]["interaction_count"] == 2
        detail = client.get(f"/api/deals/{deal['id']}").json()
        assert detail["company_name"] == deal["company_name"]
        assert detail["interactions"] == [first, second]
        assert deal["deal_value"] == DEAL_INPUT["deal_value"]
        assert deal["created_at"].endswith("Z")
        assert client.get(f"/api/deals/{deal['id']}/notes").json() == [first, second]
        assert first["interaction_type"] == "call"
        assert second["interaction_type"] == "note"
        assert second["timestamp"].endswith("Z")
        assert second["memory_sync_status"] == "not_configured"


def test_missing_deals_and_invalid_inputs(client):
    missing = uuid4()
    assert client.get(f"/api/deals/{missing}").status_code == 404
    assert client.get(f"/api/deals/{missing}/notes").status_code == 404
    assert client.post(f"/api/deals/{missing}/notes", json={"content": "Example"}).status_code == 404
    assert client.get("/api/deals/0").status_code == 422
    for invalid in (
        {"company_name": "  "}, {"deal_value": -1}, {"deal_value": "0.001"},
        {"stage": "Evaluation"}, {"status": "Open"}, {"health_score": -1}, {"health_score": 101},
    ):
        assert client.post("/api/deals", json={**DEAL_INPUT, **invalid}).status_code == 422
    deal_id = post_deal(client)["id"]
    assert client.post(f"/api/deals/{deal_id}/notes", json={"content": "  "}).status_code == 422
    assert client.post(
        f"/api/deals/{deal_id}/notes", json={"content": "Example", "type": "unsupported"}
    ).status_code == 422


def test_frontend_create_timeline_search_and_dashboard(client):
    response = client.post("/api/deals", json={
        "company": "Acme Technologies", "value": 1500000, "stage": "Discovery", "status": "New",
    })
    assert response.status_code == 201, response.text
    deal = response.json()
    assert deal["company_name"] == "Acme Technologies"
    assert deal["deal_value"] == 1500000
    path = f"/api/deals/{deal['id']}"
    first = client.post(f"{path}/interactions", json={
        "type": "call", "title": "Purchase postponed", "content": "Purchase postponed for review.",
    })
    second = client.post(f"{path}/interactions", json={
        "type": "meeting", "title": "Another delay", "content": "Purchase postponed again in the meeting.",
    })
    assert first.status_code == second.status_code == 201
    assert first.json()["title"] == "Purchase postponed"
    assert first.json()["interaction_type"] == "call"
    assert first.json()["memory_status"] == "synced"
    assert first.json()["memory_sync_status"] == "not_configured"
    interactions = [first.json(), second.json()]
    assert client.get(f"{path}/interactions").json() == interactions
    detail = client.get(path).json()
    assert detail["interactions"] == interactions
    assert detail["last_interaction_at"] == second.json()["timestamp"]
    assert detail["status"] == "At Risk"
    assert detail["recorded_status"] == "New"
    assert client.get(f"{path}/risks").json()[0]["source_interaction_ids"] == [
        str(item["id"]) for item in interactions
    ]
    assert client.get("/api/deals", params={"search": "ACME"}).json()[0]["id"] == deal["id"]
    assert client.get("/api/deals", params={"search": "Example"}).json() == []

    dashboard = client.get("/api/dashboard").json()
    assert dashboard["metrics"] == {
        "total_deals": 1, "pipeline_value": 1500000, "at_risk_deals": 1,
        "recent_activity": 2, "won_value": 0, "value_at_risk": 1500000,
    }
    assert dashboard["pipeline"] == [{"stage": "Discovery", "count": 1, "value": 1500000}]
    assert dashboard["interactions"][0]["company_name"] == "Acme Technologies"
    assert dashboard["priority_deals"][0]["deal"]["id"] == deal["id"]
    assert dashboard["priority_deals"][0]["reasons"][0]["id"] == "repeated-postponements"


def test_interaction_accepts_optional_occurrence_date(client):
    deal_id = post_deal(client)["id"]
    path = f"/api/deals/{deal_id}/interactions"
    stored = client.post(path, json={
        "type": "meeting", "content": "The buyer confirmed the agenda.",
        "date": "2026-12-17T10:00:00+05:30",
    })
    assert stored.status_code == 201, stored.text
    assert stored.json()["timestamp"] == "2026-12-17T04:30:00Z"
    assert client.get(path).json() == [stored.json()]
    assert client.post(path, json={"content": "Missing timezone", "date": "2026-12-17T10:00:00"}).status_code == 422


def test_portfolio_derives_risk_from_open_blockers_and_matching_resolutions(client):
    deal_id = post_deal(client, status="On Track")["id"]
    other_id = post_deal(client, company_name="Other customer", status="On Track")["id"]
    path = f"/api/deals/{deal_id}"
    post_note(client, deal_id, "The buyer blocked off calendar time for a call.")
    assert client.get(path).json()["status"] == "On Track"

    security = post_note(client, deal_id, "The security review is blocked.")
    privacy = post_note(client, deal_id, "The deal is blocked by data residency.")
    other = post_note(client, other_id, "The security review is blocked.")
    assert client.get(path).json()["status"] == "At Risk"

    portfolio = client.get("/api/intelligence").json()
    assert {(item["deal_id"], tuple(item["source_interaction_ids"])) for item in portfolio["objections"]} == {
        (deal_id, (str(security["id"]),)),
        (deal_id, (str(privacy["id"]),)),
        (other_id, (str(other["id"]),)),
    }
    assert {item["deal_id"] for item in portfolio["interactions"]} == {deal_id, other_id}
    assert portfolio["memory_sync"] == {
        "total": 4, "synced": 0, "pending": 0, "failed": 0, "not_configured": 4,
    }

    post_note(client, deal_id, "The buyer has not cleared the security review.")
    assert client.get(path).json()["open_objections"] == 2
    post_note(client, deal_id, "The security review has been approved.")
    remaining = client.get(path).json()
    assert remaining["recorded_status"] == "On Track"
    assert [
        item["source_interaction_ids"]
        for item in remaining["objections"]
        if item["status"] == "open"
    ] == [[str(privacy["id"])]]
    post_note(client, deal_id, "The data residency concern was resolved.")
    cleared = client.get(path).json()
    assert cleared["status"] == cleared["recorded_status"] == "On Track"
    assert cleared["open_objections"] == 0
    assert client.get("/api/dashboard").json()["metrics"]["at_risk_deals"] == 1
