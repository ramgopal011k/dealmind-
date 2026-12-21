from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from conftest import TEST_WORKSPACE, add_workspace, post_deal, post_note, workspace_client
from app.database import Database, WorkspaceDatabase
from app.schemas.interaction import InteractionCreate


def test_posting_note_or_interaction_persists_concerns_and_objections(client):
    deal = post_deal(client, company_name="Signal Corp")
    deal_id = UUID(deal["id"])

    note = post_note(
        client,
        deal["id"],
        "The buyer raised concerns about compliance review. The security review is blocked.",
    )
    interaction_resp = client.post(
        f"/api/deals/{deal['id']}/interactions",
        json={
            "type": "call",
            "title": "Pricing call",
            "content": "Legal approval is still pending until Q2.",
        },
    )
    assert interaction_resp.status_code == 201, interaction_resp.text
    call = interaction_resp.json()

    repo = WorkspaceDatabase(client.app.state.database, TEST_WORKSPACE)
    concerns = repo.list_concerns(deal_id)
    objections = repo.list_objections(deal_id)

    assert {item.quote for item in concerns} == {
        "The buyer raised concerns about compliance review",
        "The security review is blocked",
    }
    for concern in concerns:
        assert concern.status == "open"
        assert concern.source_interaction_id == UUID(note["id"])
        assert concern.quote in note["content"]
        assert concern.fingerprint

    by_source = {item.source_interaction_id: item for item in objections}
    assert UUID(note["id"]) in by_source
    assert by_source[UUID(note["id"])].quote == "The security review is blocked"
    assert by_source[UUID(note["id"])].quote in note["content"]
    assert by_source[UUID(note["id"])].severity == "high"
    assert by_source[UUID(note["id"])].status == "open"

    assert UUID(call["id"]) in by_source
    assert by_source[UUID(call["id"])].quote == "Legal approval is still pending until Q2"
    assert by_source[UUID(call["id"])].quote in call["content"]


def test_extraction_preserves_resolved_and_dismissed_signals_and_respects_workspace_isolation(settings):
    other_workspace = uuid4()
    add_workspace(settings, other_workspace, "Other WS")

    with workspace_client(settings) as client:
        deal = post_deal(client, company_name="Acme")
        deal_id = UUID(deal["id"])
        post_note(
            client,
            deal["id"],
            "The buyer raised concerns about data residency. The deal is blocked by budget.",
        )

        database = client.app.state.database
        repo = WorkspaceDatabase(database, TEST_WORKSPACE)
        other_repo = WorkspaceDatabase(database, other_workspace)

        concern, = repo.list_concerns(deal_id)
        objection, = repo.list_objections(deal_id)
        assert other_repo.list_concerns(deal_id) == []
        assert other_repo.list_objections(deal_id) == []

        now = datetime.now(UTC)
        with database.engine.begin() as connection:
            connection.execute(
                database.concerns.update()
                .where(database.concerns.c.id == concern.id)
                .values(status="dismissed", updated_at=now)
            )
            connection.execute(
                database.objections.update()
                .where(database.objections.c.id == objection.id)
                .values(status="resolved", updated_at=now)
            )

        # Follow-up note repeating both topics must not recreate or overwrite them.
        post_note(
            client,
            deal["id"],
            "Again, concerns about data residency. Again, the deal is blocked by budget.",
        )

        concerns_after = repo.list_concerns(deal_id)
        objections_after = repo.list_objections(deal_id)
        assert [(c.id, c.status, c.fingerprint) for c in concerns_after] == [
            (concern.id, "dismissed", concern.fingerprint)
        ]
        assert [(o.id, o.status, o.fingerprint) for o in objections_after] == [
            (objection.id, "resolved", objection.fingerprint)
        ]


def test_resolution_sentence_resolves_open_signal_without_changing_dismissed(client):
    deal = post_deal(client, company_name="Resolve Co")
    deal_id = UUID(deal["id"])

    post_note(
        client,
        deal["id"],
        "The security review is blocked. The deal is blocked by budget.",
    )
    database = client.app.state.database
    repo = WorkspaceDatabase(database, TEST_WORKSPACE)
    objections = {item.quote: item for item in repo.list_objections(deal_id)}
    budget = objections["The deal is blocked by budget"]
    security = objections["The security review is blocked"]

    with database.engine.begin() as connection:
        connection.execute(
            database.objections.update()
            .where(database.objections.c.id == budget.id)
            .values(status="dismissed", updated_at=datetime.now(UTC))
        )

    post_note(
        client,
        deal["id"],
        "The security review has been approved. The budget was approved.",
    )

    after = {item.id: item.status for item in repo.list_objections(deal_id)}
    assert after[security.id] == "resolved"
    assert after[budget.id] == "dismissed"


def test_backfill_is_idempotent_and_preserves_resolved_and_dismissed(settings):
    from app.backfill_signals import run_backfill

    other_workspace = uuid4()
    add_workspace(settings, other_workspace, "Second WS")

    with workspace_client(settings) as client:
        deal_id = UUID(post_deal(client, company_name="Backfill Co")["id"])
        repo = WorkspaceDatabase(client.app.state.database, TEST_WORKSPACE)
        base = datetime(2026, 12, 1, 10, 0, tzinfo=UTC)
        # Insert raw interactions directly (simulating pre-Wave-1 rows without extracted signals).
        first = repo.create_interaction(
            deal_id,
            InteractionCreate(
                type="call",
                title="Discovery",
                content="Security review concerns came up. The budget is blocked.",
                date=base,
            ),
            "not_configured",
        )
        repo.create_interaction(
            deal_id,
            InteractionCreate(
                type="email",
                title="Follow-up",
                content="Unresolved concern about data residency. Procurement is blocked.",
                date=base + timedelta(days=1),
            ),
            "not_configured",
        )
        assert repo.list_concerns(deal_id) == []
        assert repo.list_objections(deal_id) == []

    database = Database(settings)
    try:
        summary_1 = run_backfill(database)
        assert summary_1.processed_interactions == 2
        assert summary_1.concerns_created == 2
        assert summary_1.objections_created == 2

        repo = WorkspaceDatabase(database, TEST_WORKSPACE)
        concerns = repo.list_concerns(deal_id)
        objections = repo.list_objections(deal_id)
        assert len(concerns) == 2
        assert len(objections) == 2
        assert any(c.source_interaction_id == first.id for c in concerns)

        # Dismiss one concern and resolve one objection.
        dismissed_concern = concerns[0]
        resolved_objection = objections[0]
        with database.engine.begin() as connection:
            connection.execute(
                database.concerns.update()
                .where(database.concerns.c.id == dismissed_concern.id)
                .values(status="dismissed", updated_at=datetime.now(UTC))
            )
            connection.execute(
                database.objections.update()
                .where(database.objections.c.id == resolved_objection.id)
                .values(status="resolved", updated_at=datetime.now(UTC))
            )

        # Re-running backfill must be a complete no-op on counts, IDs, and statuses.
        summary_2 = run_backfill(database)
        assert summary_2.concerns_created == 0
        assert summary_2.objections_created == 0
        assert summary_2.signals_resolved == 0

        assert [(c.id, c.status, c.fingerprint) for c in repo.list_concerns(deal_id)] == [
            (c.id, "dismissed" if c.id == dismissed_concern.id else c.status, c.fingerprint)
            for c in concerns
        ]
        assert [(o.id, o.status, o.fingerprint) for o in repo.list_objections(deal_id)] == [
            (o.id, "resolved" if o.id == resolved_objection.id else o.status, o.fingerprint)
            for o in objections
        ]
    finally:
        database.engine.dispose()


def test_backfill_cli_entrypoint(settings, monkeypatch):
    from app import backfill_signals

    with workspace_client(settings) as client:
        deal_id = UUID(post_deal(client, company_name="CLI Co")["id"])
        repo = WorkspaceDatabase(client.app.state.database, TEST_WORKSPACE)
        repo.create_interaction(
            deal_id,
            InteractionCreate(
                type="note",
                title="Note",
                content="The security review is blocked.",
            ),
            "not_configured",
        )

    monkeypatch.setattr(backfill_signals, "Settings", lambda: settings)
    assert backfill_signals.main(["--workspace-id", str(TEST_WORKSPACE)]) == 0

    database = Database(settings)
    try:
        repo = WorkspaceDatabase(database, TEST_WORKSPACE)
        objections = repo.list_objections(deal_id)
        assert len(objections) == 1
        assert objections[0].quote == "The security review is blocked"
    finally:
        database.engine.dispose()
