"""Move existing records to workspace-scoped tables with UUID identifiers."""

from datetime import UTC, datetime
from itertools import chain
from uuid import uuid4

from alembic import op
import sqlalchemy as sa

from app.schema_v2 import workspace_schema


revision = "0002_workspaces"
down_revision = "0001_legacy"
branch_labels = None
depends_on = None

STAGES = {
    "discovery": "Discovery", "qualification": "Qualification", "evaluation": "Qualification",
    "proposal": "Proposal", "negotiation": "Negotiation", "closed won": "Closed Won",
    "closed lost": "Closed Lost",
}
STATUSES = {
    "new": "New", "on track": "On Track", "open": "On Track", "active": "On Track",
    "at risk": "At Risk", "stalled": "Stalled", "won": "Won", "lost": "Lost",
}


def _canonical(value, allowed, table, column, row_id):
    normalized = allowed.get(value.strip().casefold())
    if normalized is None:
        raise RuntimeError(f"Normalize {table}.{column} on legacy row {row_id} before migrating.")
    return normalized


def _copy_legacy(bind, old, new):
    deals = bind.execute(sa.select(old["deals"])).mappings()
    first = deals.fetchone()
    if first is None:
        for name in ("interactions", "memory_banks"):
            if bind.execute(sa.select(old[name]).limit(1)).first() is not None:
                raise RuntimeError(f"The legacy {name} table contains rows without deals.")
        return

    workspace_id = uuid4()
    now = datetime.now(UTC)
    bind.execute(new["workspaces"].insert().values(
        id=workspace_id, name="Legacy DealMind data", created_at=now,
    ))
    ids = {}
    for original in chain((first,), deals):
        fields = dict(original)
        legacy_id = fields.pop("id")
        ids[legacy_id] = uuid4()
        fields["stage"] = _canonical(fields["stage"], STAGES, "deals", "stage", legacy_id)
        fields["status"] = _canonical(fields["status"], STATUSES, "deals", "status", legacy_id)
        bind.execute(new["deals"].insert().values(
            **fields, id=ids[legacy_id], workspace_id=workspace_id, updated_at=fields["created_at"],
        ))

    interaction_types = {kind: kind for kind in ("note", "call", "email", "meeting")}
    for original in bind.execute(sa.select(old["interactions"])).mappings():
        fields = dict(original)
        legacy_id = fields.pop("id")
        deal_id = ids[fields.pop("deal_id")]
        fields["interaction_type"] = _canonical(
            fields["interaction_type"], interaction_types, "interactions", "interaction_type", legacy_id,
        )
        bind.execute(new["interactions"].insert().values(
            **fields, id=uuid4(), legacy_id=legacy_id, deal_id=deal_id,
            workspace_id=workspace_id, created_at=fields["timestamp"],
        ))

    for original in bind.execute(sa.select(old["memory_banks"])).mappings():
        bind.execute(new["memory_banks"].insert().values(
            deal_id=ids[original["deal_id"]], bank_id=original["bank_id"], workspace_id=workspace_id,
        ))


def _enable_rls(schema):
    for table in ("workspaces", "profiles", "deals", "interactions", "memory_banks"):
        op.execute(f"ALTER TABLE {schema}.{table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"REVOKE ALL ON TABLE {schema}.{table} FROM PUBLIC, anon, authenticated")
    op.execute(f"""CREATE POLICY own_active_profile ON {schema}.profiles
        FOR SELECT TO authenticated USING (id = (SELECT auth.uid()) AND active)""")

    for table in ("workspaces", "deals", "interactions", "memory_banks"):
        workspace_column = "id" if table == "workspaces" else "workspace_id"
        op.execute(f"""CREATE POLICY workspace_member ON {schema}.{table}
            FOR SELECT TO authenticated USING (EXISTS (
                SELECT 1 FROM {schema}.profiles AS profile
                WHERE profile.id = (SELECT auth.uid()) AND profile.active
                    AND profile.workspace_id = {table}.{workspace_column}
            ))""")


def upgrade():
    bind = op.get_bind()
    schema = op.get_context().version_table_schema
    legacy_metadata = sa.MetaData(schema=schema)
    legacy_tables = ("deals", "interactions", "memory_banks")
    if schema:
        # Keep a legacy writer from committing rows after the copy has started.
        tables = ", ".join(f"{schema}.{name}" for name in legacy_tables)
        bind.exec_driver_sql(f"LOCK TABLE {tables} IN ACCESS EXCLUSIVE MODE")
    old = {name: sa.Table(name, legacy_metadata, autoload_with=bind) for name in legacy_tables}
    metadata = workspace_schema(schema, suffix="_workspace", auth_foreign_key=bool(schema))
    prefix = f"{schema}." if schema else ""
    new = {name: metadata.tables[f"{prefix}{name}"] for name in ("workspaces", "profiles")}
    new.update({name: metadata.tables[f"{prefix}{name}_workspace"] for name in legacy_tables})
    metadata.create_all(bind, tables=list(new.values()), checkfirst=False)
    _copy_legacy(bind, old, new)
    for name in reversed(legacy_tables):
        op.drop_table(name, schema=schema)
    for name in legacy_tables:
        op.rename_table(f"{name}_workspace", name, schema=schema)
    if schema:
        _enable_rls(schema)


def downgrade():
    raise RuntimeError("Restore the pre-migration backup to recover the original integer IDs.")
