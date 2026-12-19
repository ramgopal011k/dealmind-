from datetime import UTC, datetime

import pytest
from sqlalchemy import MetaData, Table, inspect, select, text

from app.database import Database, WorkspaceDatabase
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
