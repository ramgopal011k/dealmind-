from datetime import UTC, datetime
from uuid import uuid4

import pytest
from sqlalchemy import MetaData, Table, inspect, select, text
from sqlalchemy.exc import IntegrityError

from app.database import Database, WorkspaceDatabase
from app.schema_v2 import workspace_schema
from app.services.memory_service import original_history
from conftest import migrate


def _legacy_deal(settings, stage="Evaluation"):
    migrate(settings, "0001_legacy")
    database = Database(settings)
    now = datetime.now(UTC)
    try:
        with database.engine.begin() as connection:
            metadata = MetaData()
            deals = Table("deals", metadata, autoload_with=connection)
            interactions = Table("interactions", metadata, autoload_with=connection)
            banks = Table("memory_banks", metadata, autoload_with=connection)
            connection.execute(deals.insert().values(
                id=41, company_name="Legacy example", deal_value=25000,
                stage=stage, status="Open", created_at=now,
            ))
            connection.execute(interactions.insert().values(
                id=55, deal_id=41, interaction_type="CALL", title="Review", content="Original note",
                timestamp=now, memory_sync_status="synced",
            ))
            connection.execute(banks.insert().values(deal_id=41, bank_id="existing-memory-bank"))
            # Match a pre-Alembic database created by the old app.
            connection.execute(text("DROP TABLE alembic_version"))
    finally:
        database.engine.dispose()


def test_migrate_unversioned_database_preserves_originals_and_memory(empty_settings):
    _legacy_deal(empty_settings)
    migrate(empty_settings)
    migrate(empty_settings)
    database = Database(empty_settings)
    try:
        with database.engine.connect() as connection:
            workspace = connection.execute(select(database.workspaces)).mappings().one()
            assert workspace["name"] == "Legacy DealMind data"
            assert connection.execute(select(database.profiles)).first() is None
            assert not inspect(connection).has_table("deals_workspace")
        scoped = WorkspaceDatabase(database, workspace["id"])
        deal, = scoped.list_deals()
        assert (deal.company_name, deal.stage, deal.status) == ("Legacy example", "Qualification", "On Track")
        assert deal.created_at == deal.updated_at
        record, = scoped.list_interactions(deal.id)
        assert (record.content, record.interaction_type, record.legacy_id) == ("Original note", "call", 55)
        assert "legacy_id" not in record.model_dump()
        assert scoped.get_memory_bank(deal.id) == "existing-memory-bank"
        assert original_history([record], ("interaction-55",)) == [record]
    finally:
        database.engine.dispose()


def test_migration_leaves_unknown_legacy_values_and_schema_intact(empty_settings):
    _legacy_deal(empty_settings, stage="Custom stage")
    with pytest.raises(RuntimeError, match="Normalize deals.stage on legacy row 41"):
        migrate(empty_settings)
    database = Database(empty_settings)
    try:
        with database.engine.connect() as connection:
            assert connection.scalar(text("SELECT stage FROM deals WHERE id = 41")) == "Custom stage"
            assert connection.scalar(text("SELECT content FROM interactions WHERE id = 55")) == "Original note"
            assert not inspect(connection).has_table("workspaces")
    finally:
        database.engine.dispose()


def test_wave1_migration_normalizes_member_role_and_creates_signal_tables(empty_settings):
    migrate(empty_settings, "0002_workspaces")
    database = Database(empty_settings)
    workspace_id = uuid4()
    member_id = uuid4()
    deal_id = uuid4()
    interaction_id = uuid4()
    now = datetime.now(UTC)
    try:
        with database.engine.begin() as connection:
            v2 = workspace_schema(None)
            workspaces = v2.tables["workspaces"]
            profiles = v2.tables["profiles"]
            deals = v2.tables["deals"]
            interactions = v2.tables["interactions"]
            connection.execute(workspaces.insert().values(
                id=workspace_id, name="Acme Workspace", created_at=now,
            ))
            connection.execute(profiles.insert().values(
                id=member_id, workspace_id=workspace_id, email="rep@example.invalid",
                full_name="Rep User", role="member", active=True, created_at=now,
            ))
            connection.execute(deals.insert().values(
                id=deal_id, workspace_id=workspace_id, company_name="Acme",
                deal_value=10000, stage="Discovery", status="On Track",
                owner_id=member_id, created_at=now, updated_at=now,
            ))
            connection.execute(interactions.insert().values(
                id=interaction_id, workspace_id=workspace_id, deal_id=deal_id,
                interaction_type="call", title="Intro", content="Security review is blocked.",
                timestamp=now, created_at=now, memory_sync_status="not_configured",
            ))
    finally:
        database.engine.dispose()

    migrate(empty_settings)
    # Re-running upgrade at head is a no-op.
    migrate(empty_settings)

    database = Database(empty_settings)
    try:
        with database.engine.connect() as connection:
            inspector = inspect(connection)
            for table_name in ("concerns", "objections", "briefs", "ai_usage", "deal_events"):
                assert inspector.has_table(table_name), f"missing {table_name}"

            workspace_cols = {col["name"] for col in inspector.get_columns("workspaces")}
            assert "timezone" in workspace_cols
            timezone = connection.scalar(
                select(database.workspaces.c.timezone).where(database.workspaces.c.id == workspace_id)
            )
            assert timezone == "UTC"

            usage_cols = {col["name"] for col in inspector.get_columns("ai_usage")}
            assert {"ask_count", "auto_brief_count", "manual_brief_count"} <= usage_cols

            event_indexes = {idx["name"] for idx in inspector.get_indexes("deal_events")}
            assert "ix_deal_events_workspace_deal_created" in event_indexes

            role = connection.scalar(
                select(database.profiles.c.role).where(database.profiles.c.id == member_id)
            )
            assert role == "rep"

            # Foreign key from deals.owner_id to profiles.id remains intact.
            owner_id = connection.scalar(
                select(database.deals.c.owner_id).where(database.deals.c.id == deal_id)
            )
            assert owner_id == member_id

            # Useful indexes exist for Ticket 06 read paths.
            interaction_indexes = {idx["name"] for idx in inspector.get_indexes("interactions")}
            assert "ix_interactions_workspace_timestamp" in interaction_indexes
            concern_indexes = {idx["name"] for idx in inspector.get_indexes("concerns")}
            assert "ix_concerns_workspace_deal_status" in concern_indexes
            objection_indexes = {idx["name"] for idx in inspector.get_indexes("objections")}
            assert "ix_objections_workspace_deal_status" in objection_indexes

        for bad_role in ("member", "admin"):
            with pytest.raises(IntegrityError), database.engine.begin() as connection:
                connection.execute(database.profiles.insert().values(
                    id=uuid4(), workspace_id=workspace_id, email=f"{bad_role}@example.invalid",
                    full_name="Invalid Role", role=bad_role, active=True, created_at=now,
                ))

        # Valid roles owner, manager, rep are accepted.
        with database.engine.begin() as connection:
            for valid_role in ("owner", "manager", "rep"):
                connection.execute(database.profiles.insert().values(
                    id=uuid4(), workspace_id=workspace_id, email=f"{valid_role}@example.invalid",
                    full_name=f"Role {valid_role}", role=valid_role, active=True, created_at=now,
                ))

        # Composite foreign key rejects cross-workspace interaction citation on concerns.
        other_workspace = uuid4()
        other_deal = uuid4()
        with database.engine.begin() as connection:
            connection.execute(database.workspaces.insert().values(
                id=other_workspace, name="Other", created_at=now,
            ))
            connection.execute(database.deals.insert().values(
                id=other_deal, workspace_id=other_workspace, company_name="OtherCo",
                deal_value=5000, stage="Discovery", status="New",
                created_at=now, updated_at=now,
            ))
        with pytest.raises(IntegrityError), database.engine.begin() as connection:
            connection.execute(database.concerns.insert().values(
                id=uuid4(), workspace_id=other_workspace, deal_id=other_deal,
                label="Concern", detail="Detail", category="general", severity="medium",
                status="open", quote="Security review is blocked",
                source_interaction_id=interaction_id, fingerprint="fp-1",
                created_at=now, updated_at=now,
            ))
    finally:
        database.engine.dispose()


def test_wave1_migration_enables_rls_on_postgres_schema():
    from importlib.util import module_from_spec, spec_from_file_location
    from pathlib import Path

    migration_path = (
        Path(__file__).resolve().parent.parent
        / "migrations" / "versions" / "0003_signals_briefs_usage.py"
    )
    spec = spec_from_file_location("migration_0003", migration_path)
    module = module_from_spec(spec)
    spec.loader.exec_module(module)

    statements = []
    original_execute = module.op.execute
    module.op.execute = lambda sql: statements.append(sql)
    try:
        module._enable_rls("dealmind_accounts")
    finally:
        module.op.execute = original_execute

    joined = "\n".join(statements)
    for table in ("concerns", "objections", "briefs", "ai_usage", "deal_events"):
        assert f"ALTER TABLE dealmind_accounts.{table} ENABLE ROW LEVEL SECURITY" in joined
        assert f"REVOKE ALL ON TABLE dealmind_accounts.{table} FROM PUBLIC, anon, authenticated" in joined
        assert f"CREATE POLICY workspace_member ON dealmind_accounts.{table}" in joined
        assert f"profile.workspace_id = {table}.workspace_id" in joined


def test_wave2_contacts_migration_creates_tables_constraints_and_downgrades(empty_settings):
    migrate(empty_settings, "0003_signals_briefs_usage")
    migrate(empty_settings)
    # Re-running upgrade at head is a no-op.
    migrate(empty_settings)

    database = Database(empty_settings)
    ws_a = uuid4()
    ws_b = uuid4()
    deal_a = uuid4()
    contact_a = uuid4()
    contact_b = uuid4()
    now = datetime.now(UTC)
    try:
        with database.engine.connect() as connection:
            inspector = inspect(connection)
            assert inspector.has_table("contacts")
            assert inspector.has_table("deal_contacts")

            contact_cols = {col["name"] for col in inspector.get_columns("contacts")}
            assert {
                "id", "workspace_id", "name", "normalized_name", "email",
                "company_name", "normalized_company", "title", "phone",
                "created_at", "updated_at",
            } <= contact_cols

            dc_cols = {col["name"] for col in inspector.get_columns("deal_contacts")}
            assert {"workspace_id", "deal_id", "contact_id", "role", "created_at"} <= dc_cols

        with database.engine.begin() as connection:
            connection.execute(database.workspaces.insert().values([
                {"id": ws_a, "name": "Workspace A", "created_at": now},
                {"id": ws_b, "name": "Workspace B", "created_at": now},
            ]))
            connection.execute(database.deals.insert().values(
                id=deal_a, workspace_id=ws_a, company_name="Acme",
                deal_value=10000, stage="Discovery", status="On Track",
                created_at=now, updated_at=now,
            ))
            connection.execute(database.contacts.insert().values([
                {
                    "id": contact_a, "workspace_id": ws_a, "name": "Priya Sharma",
                    "normalized_name": "priya sharma", "email": "priya@acme.example",
                    "company_name": "Acme", "normalized_company": "acme",
                    "title": "VP Security", "phone": None, "created_at": now, "updated_at": now,
                },
                {
                    # Same email in another workspace is allowed.
                    "id": contact_b, "workspace_id": ws_b, "name": "Priya Sharma",
                    "normalized_name": "priya sharma", "email": "priya@acme.example",
                    "company_name": "Acme", "normalized_company": "acme",
                    "title": None, "phone": None, "created_at": now, "updated_at": now,
                },
                {
                    # Multiple NULL emails in the same workspace are allowed.
                    "id": uuid4(), "workspace_id": ws_a, "name": "Arjun Mehta",
                    "normalized_name": "arjun mehta", "email": None,
                    "company_name": "Acme", "normalized_company": "acme",
                    "title": None, "phone": None, "created_at": now, "updated_at": now,
                },
                {
                    "id": uuid4(), "workspace_id": ws_a, "name": "Rhea Nair",
                    "normalized_name": "rhea nair", "email": None,
                    "company_name": "Acme", "normalized_company": "acme",
                    "title": None, "phone": None, "created_at": now, "updated_at": now,
                },
            ]))
            connection.execute(database.deal_contacts.insert().values(
                workspace_id=ws_a, deal_id=deal_a, contact_id=contact_a,
                role="Security Lead", created_at=now,
            ))

        # Duplicate email within the same workspace is rejected.
        with pytest.raises(IntegrityError), database.engine.begin() as connection:
            connection.execute(database.contacts.insert().values(
                id=uuid4(), workspace_id=ws_a, name="Duplicate Priya",
                normalized_name="duplicate priya", email="priya@acme.example",
                company_name="Acme", normalized_company="acme",
                title=None, phone=None, created_at=now, updated_at=now,
            ))

        # Cross-workspace contact link on deal_contacts is rejected by composite FK.
        with pytest.raises(IntegrityError), database.engine.begin() as connection:
            connection.execute(database.deal_contacts.insert().values(
                workspace_id=ws_a, deal_id=deal_a, contact_id=contact_b,
                role=None, created_at=now,
            ))
    finally:
        database.engine.dispose()


def test_wave2_contacts_migration_enables_rls_on_postgres_schema():
    from importlib.util import module_from_spec, spec_from_file_location
    from pathlib import Path

    migration_path = (
        Path(__file__).resolve().parent.parent
        / "migrations" / "versions" / "0004_contacts.py"
    )
    spec = spec_from_file_location("migration_0004", migration_path)
    module = module_from_spec(spec)
    spec.loader.exec_module(module)

    statements = []
    original_execute = module.op.execute
    module.op.execute = lambda sql: statements.append(sql)
    try:
        module._enable_rls("dealmind_accounts")
    finally:
        module.op.execute = original_execute

    joined = "\n".join(statements)
    for table in ("contacts", "deal_contacts"):
        assert f"ALTER TABLE dealmind_accounts.{table} ENABLE ROW LEVEL SECURITY" in joined
        assert f"REVOKE ALL ON TABLE dealmind_accounts.{table} FROM PUBLIC, anon, authenticated" in joined
        assert f"CREATE POLICY workspace_member ON dealmind_accounts.{table}" in joined
        assert f"profile.workspace_id = {table}.workspace_id" in joined


def test_wave2_commitments_migration_enables_rls_on_postgres_schema():
    from importlib.util import module_from_spec, spec_from_file_location
    from pathlib import Path

    migration_path = (
        Path(__file__).resolve().parent.parent
        / "migrations" / "versions" / "0005_commitments.py"
    )
    spec = spec_from_file_location("migration_0005", migration_path)
    module = module_from_spec(spec)
    spec.loader.exec_module(module)

    statements = []
    original_execute = module.op.execute
    module.op.execute = lambda sql: statements.append(sql)
    try:
        module._enable_rls("dealmind_accounts")
    finally:
        module.op.execute = original_execute

    joined = "\n".join(statements)
    assert "ALTER TABLE dealmind_accounts.commitments ENABLE ROW LEVEL SECURITY" in joined
    assert "REVOKE ALL ON TABLE dealmind_accounts.commitments FROM PUBLIC, anon, authenticated" in joined
    assert "CREATE POLICY workspace_member ON dealmind_accounts.commitments" in joined
    assert "profile.workspace_id = commitments.workspace_id" in joined

