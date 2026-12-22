"""Add workspace-scoped contacts and deal_contacts tables."""

from alembic import op

from app.schema_v2 import workspace_schema


revision = "0004_contacts"
down_revision = "0003_signals_briefs_usage"
branch_labels = None
depends_on = None

NEW_TABLES = ("contacts", "deal_contacts")


def _enable_rls(schema):
    for table in NEW_TABLES:
        op.execute(f"ALTER TABLE {schema}.{table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"REVOKE ALL ON TABLE {schema}.{table} FROM PUBLIC, anon, authenticated")
        op.execute(f"""CREATE POLICY workspace_member ON {schema}.{table}
            FOR SELECT TO authenticated USING (EXISTS (
                SELECT 1 FROM {schema}.profiles AS profile
                WHERE profile.id = (SELECT auth.uid()) AND profile.active
                    AND profile.workspace_id = {table}.workspace_id
            ))""")


def upgrade():
    bind = op.get_bind()
    schema = op.get_context().version_table_schema
    prefix = f"{schema}." if schema else ""
    metadata = workspace_schema(
        schema,
        auth_foreign_key=bool(schema),
        include_signals=True,
        include_contacts=True,
    )
    tables = [metadata.tables[f"{prefix}{name}"] for name in NEW_TABLES]
    metadata.create_all(bind, tables=tables, checkfirst=False)

    if schema:
        _enable_rls(schema)


def downgrade():
    schema = op.get_context().version_table_schema
    for table in reversed(NEW_TABLES):
        op.drop_table(table, schema=schema)
