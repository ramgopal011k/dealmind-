from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from sqlalchemy import event

from app.database import WorkspaceDatabase
from app.schemas.interaction import InteractionCreate
from conftest import TEST_WORKSPACE, add_workspace, post_deal, post_note, workspace_client


@contextmanager
def capture_sql(engine):
    statements: list[str] = []

    def listener(_conn, _cursor, statement, _parameters, _context, _executemany):
        statements.append(" ".join(statement.split()))

    event.listen(engine, "before_cursor_execute", listener)
    try:
        yield statements
    finally:
        event.remove(engine, "before_cursor_execute", listener)


def unbounded_interaction_body_queries(statements: list[str]) -> list[str]:
    bad: list[str] = []
    for sql in statements:
        lower = sql.casefold()
        if "from interactions" not in lower:
            continue
        select_clause = lower.split("from interactions", 1)[0]
        if ("content" in select_clause or ".*" in select_clause) and " limit " not in lower:
            bad.append(sql)
    return bad


def test_read_endpoints_avoid_full_workspace_interaction_scans(client, monkeypatch):
    deal = post_deal(client, company_name="Indexed Corp", status="On Track")
    other = post_deal(client, company_name="Second Corp", status="On Track")
    first_note = post_note(client, deal["id"], "The buyer raised concerns about compliance review.")
    second_note = post_note(client, deal["id"], "The security review is blocked.")
    post_note(client, other["id"], "Unrelated note for second deal.")

    def forbid_portfolio_scan(_self):
        raise AssertionError("list_portfolio_interactions() must not be called on read paths")

    monkeypatch.setattr(WorkspaceDatabase, "list_portfolio_interactions", forbid_portfolio_scan)

    engine = client.app.state.database.engine
    for path in ("/api/deals", "/api/dashboard", "/api/intelligence"):
        with capture_sql(engine) as statements:
            response = client.get(path)
        assert response.status_code == 200, f"{path}: {response.text}"
        assert unbounded_interaction_body_queries(statements) == [], (
            f"{path} ran unbounded interaction body scan: {unbounded_interaction_body_queries(statements)}"
        )
        if path == "/api/deals":
            assert not any(
                "content" in sql.casefold().split("from interactions", 1)[0]
                for sql in statements
                if "from interactions" in sql.casefold()
            ), f"/api/deals should not load interaction content at all: {statements}"

    detail_response = client.get(f"/api/deals/{deal['id']}")
    assert detail_response.status_code == 200
    assert [item["id"] for item in detail_response.json()["interactions"]] == [
        first_note["id"], second_note["id"]
    ]


def test_sql_search_filtering_matches_company_and_owner_and_escapes_wildcards(client):
    database = client.app.state.database
    owner_id = uuid4()
    now = datetime.now(UTC)
    with database.engine.begin() as connection:
        connection.execute(database.profiles.insert().values(
            id=owner_id,
            workspace_id=TEST_WORKSPACE,
            email="alice@example.invalid",
            full_name="Alice Rep",
            role="rep",
            created_at=now,
        ))

    alpha = post_deal(client, company_name="Acme 100% Corp", owner=str(owner_id))
    beta = post_deal(client, company_name="Beta_Labs")
    post_deal(client, company_name="Acme 1000 Corp")

    assert [d["id"] for d in client.get("/api/deals", params={"search": "alice"}).json()] == [alpha["id"]]
    assert [d["id"] for d in client.get("/api/deals", params={"search": "100%"}).json()] == [alpha["id"]]
    assert [d["id"] for d in client.get("/api/deals", params={"search": "beta_l"}).json()] == [beta["id"]]
    assert client.get("/api/deals", params={"search": "betaXlabs"}).json() == []
    assert client.get("/api/deals", params={"search": "missing-company"}).json() == []


def test_open_blocker_counts_exclude_resolved_and_dismissed_signals(client):
    deal = post_deal(client, company_name="Signals Co", status="On Track")
    deal_id = UUID(deal["id"])
    post_note(
        client,
        deal["id"],
        "Concerns about data residency. Concerns about compliance review. "
        "The security review is blocked. The deal is blocked by budget.",
    )

    database = client.app.state.database
    repo = WorkspaceDatabase(database, TEST_WORKSPACE)
    concerns = repo.list_concerns(deal_id)
    objections = repo.list_objections(deal_id)
    assert len(concerns) >= 2
    assert len(objections) == 2

    dismissed_concern = concerns[0]
    resolved_objection = objections[0]
    now = datetime.now(UTC)
    with database.engine.begin() as connection:
        connection.execute(
            database.concerns.update()
            .where(database.concerns.c.id == dismissed_concern.id)
            .values(status="dismissed", updated_at=now)
        )
        connection.execute(
            database.objections.update()
            .where(database.objections.c.id == resolved_objection.id)
            .values(status="resolved", updated_at=now)
        )

    expected_open_concerns = len(concerns) - 1
    summary = client.get("/api/deals").json()[0]
    assert summary["open_concerns"] == expected_open_concerns
    assert summary["open_objections"] == 1
    assert summary["risk_level"] == "High"

    intelligence = client.get("/api/intelligence").json()
    assert len(intelligence["concerns"]) == expected_open_concerns
    assert [o["id"] for o in intelligence["objections"]] == [str(objections[1].id)]

    # Resolve the final open objection; deal risk should drop back to Low.
    with database.engine.begin() as connection:
        connection.execute(
            database.objections.update()
            .where(database.objections.c.id == objections[1].id)
            .values(status="resolved", updated_at=now)
        )

    summary_after = client.get("/api/deals").json()[0]
    assert summary_after["open_objections"] == 0
    assert summary_after["status"] == "On Track"
    assert summary_after["risk_level"] == "Low"
    assert client.get("/api/dashboard").json()["metrics"]["at_risk_deals"] == 0


def test_dashboard_metrics_pipeline_and_bounded_recent_interactions(client):
    active_high = post_deal(client, company_name="High Risk Co", deal_value=1000, stage="Proposal", status="At Risk")
    active_ok = post_deal(client, company_name="Healthy Co", deal_value=500, stage="Discovery", status="On Track")
    won = post_deal(client, company_name="Won Co", deal_value=3000, stage="Closed Won", status="Won")
    post_deal(client, company_name="Lost Co", deal_value=700, stage="Closed Lost", status="Lost")

    repo = WorkspaceDatabase(client.app.state.database, TEST_WORKSPACE)
    now = datetime.now(UTC)
    old_ts = now - timedelta(days=10)
    repo.create_interaction(
        UUID(active_ok["id"]),
        InteractionCreate(type="note", title="Old", content="Earlier check-in.", date=old_ts),
        "not_configured",
    )
    created_recent_ids = []
    for index in range(8):
        target_id = active_high["id"] if index % 2 == 0 else active_ok["id"]
        rec = repo.create_interaction(
            UUID(target_id),
            InteractionCreate(
                type="call",
                title=f"Call {index}",
                content=f"Routine update {index}.",
                date=now - timedelta(hours=8 - index),
            ),
            "not_configured",
        )
        created_recent_ids.append(str(rec.id))
    # Closed deal interaction should count in total recent_activity but keep Closed Won out of pipeline.
    won_note = repo.create_interaction(
        UUID(won["id"]),
        InteractionCreate(
            type="email",
            title="Kickoff",
            content="Welcome aboard.",
            date=now - timedelta(minutes=5),
        ),
        "not_configured",
    )

    dashboard = client.get("/api/dashboard").json()
    assert dashboard["metrics"] == {
        "total_deals": 4,
        "pipeline_value": 1500,
        "at_risk_deals": 1,
        "recent_activity": 9,
        "won_value": 3000,
        "value_at_risk": 1000,
    }
    assert {item["stage"]: (item["count"], item["value"]) for item in dashboard["pipeline"]} == {
        "Proposal": (1, 1000),
        "Discovery": (1, 500),
        "Closed Won": (1, 3000),
        "Closed Lost": (1, 700),
    }
    assert len(dashboard["interactions"]) == 6
    assert [item["id"] for item in dashboard["interactions"]] == [
        str(won_note.id), *reversed(created_recent_ids[-5:])
    ]
    assert dashboard["interactions"][0]["company_name"] == "Won Co"
    assert [item["deal"]["id"] for item in dashboard["priority_deals"]] == [active_high["id"]]

    deals_by_id = {d["id"]: d for d in client.get("/api/deals").json()}
    assert deals_by_id[active_ok["id"]]["interaction_count"] == 5
    assert deals_by_id[active_high["id"]]["interaction_count"] == 4
    assert deals_by_id[won["id"]]["last_interaction_at"] == won_note.timestamp.isoformat().replace("+00:00", "Z")


def test_intelligence_memory_counts_and_bounded_recent_interactions(client):
    deal = post_deal(client, company_name="Memory Co")
    deal_id = UUID(deal["id"])
    repo = WorkspaceDatabase(client.app.state.database, TEST_WORKSPACE)
    now = datetime.now(UTC)
    statuses = ["synced", "pending", "failed", "not_configured"]
    created_ids = []
    for index in range(55):
        rec = repo.create_interaction(
            deal_id,
            InteractionCreate(
                type="note",
                title=f"Note {index}",
                content=f"Logged item {index}.",
                date=now - timedelta(minutes=60 - index),
            ),
            statuses[index % len(statuses)],
        )
        created_ids.append(str(rec.id))

    intelligence = client.get("/api/intelligence").json()
    assert len(intelligence["interactions"]) == 50
    assert [item["id"] for item in intelligence["interactions"]] == list(reversed(created_ids[-50:]))
    assert intelligence["memory_sync"] == {
        "total": 55,
        "synced": 14,
        "pending": 14,
        "failed": 14,
        "not_configured": 13,
    }


def test_indexed_aggregates_respect_workspace_isolation(settings):
    other_workspace = uuid4()
    add_workspace(settings, other_workspace, "Other WS")
    with workspace_client(settings, other_workspace) as other:
        foreign_deal = post_deal(other, company_name="Foreign Corp")
        post_note(other, foreign_deal["id"], "The foreign security review is blocked.")

    with workspace_client(settings) as client:
        own_deal = post_deal(client, company_name="Own Corp")
        own_note = post_note(client, own_deal["id"], "Routine own workspace note.")

        repo = WorkspaceDatabase(client.app.state.database, TEST_WORKSPACE)
        assert list(repo.interaction_stats_by_deal().keys()) == [UUID(own_deal["id"])]
        assert [item.id for item in repo.recent_interactions(limit=10)] == [UUID(own_note["id"])]
        assert repo.memory_status_counts() == {"not_configured": 1}
        assert repo.count_recent_interactions(datetime.now(UTC) - timedelta(days=7)) == 1
        assert [item.id for item in repo.list_deals(search="Foreign")] == []
