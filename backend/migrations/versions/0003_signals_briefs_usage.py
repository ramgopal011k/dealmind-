"""Add persisted concerns, objections, briefs, and AI usage tables; normalize profile roles."""

from alembic import op
import sqlalchemy as sa

from app.schema_v2 import ROLE_CHECK, workspace_schema


revision = "0003_signals_briefs_usage"
down_revision = "0002_workspaces"
branch_labels = None
depends_on = None

NEW_TABLES = ("concerns", "objections", "briefs", "ai_usage", "deal_events")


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


def _sqlite_rebuild_profiles(bind, include_check: bool):
    bind.exec_driver_sql("PRAGMA legacy_alter_table = ON")
    try:
        constraint = f", CONSTRAINT ck_profiles_role CHECK ({ROLE_CHECK})" if include_check else ""
        bind.exec_driver_sql(f"""
            CREATE TABLE profiles_new (
                id CHAR(32) NOT NULL,
                workspace_id CHAR(32) NOT NULL,
                email VARCHAR(320) NOT NULL,
                full_name VARCHAR(200) NOT NULL,
                role VARCHAR(32) NOT NULL,
                active BOOLEAN DEFAULT 1 NOT NULL,
                created_at DATETIME NOT NULL,
                PRIMARY KEY (id),
                CONSTRAINT uq_profiles_id_workspace UNIQUE (id, workspace_id),
                FOREIGN KEY(workspace_id) REFERENCES workspaces (id){constraint}
            )
        """)
        bind.exec_driver_sql("""
            INSERT INTO profiles_new (id, workspace_id, email, full_name, role, active, created_at)
            SELECT id, workspace_id, email, full_name, role, active, created_at FROM profiles
        """)
        bind.exec_driver_sql("DROP TABLE profiles")
        bind.exec_driver_sql("ALTER TABLE profiles_new RENAME TO profiles")
        bind.exec_driver_sql("CREATE INDEX ix_profiles_workspace_id ON profiles (workspace_id)")
    finally:
        bind.exec_driver_sql("PRAGMA legacy_alter_table = OFF")


def upgrade():
    bind = op.get_bind()
    schema = op.get_context().version_table_schema
    prefix = f"{schema}." if schema else ""
    metadata = workspace_schema(schema, auth_foreign_key=bool(schema), include_signals=True)
    profiles = metadata.tables[f"{prefix}profiles"]

    op.add_column(
        "workspaces",
        sa.Column("timezone", sa.String(length=64), nullable=False, server_default="UTC"),
        schema=schema,
    )

    bind.execute(
        sa.update(profiles).where(profiles.c.role == "member").values(role="rep")
    )

    if bind.dialect.name == "sqlite":
        _sqlite_rebuild_profiles(bind, include_check=True)
        op.create_index(
            "uq_interactions_id_workspace_deal",
            "interactions",
            ["id", "workspace_id", "deal_id"],
            unique=True,
            schema=schema,
        )
    else:
        op.create_check_constraint("ck_profiles_role", "profiles", ROLE_CHECK, schema=schema)
        op.create_unique_constraint(
            "uq_interactions_id_workspace_deal",
            "interactions",
            ["id", "workspace_id", "deal_id"],
            schema=schema,
        )

    op.create_index(
        "ix_interactions_workspace_timestamp",
        "interactions",
        ["workspace_id", "timestamp"],
        schema=schema,
    )

    tables = [metadata.tables[f"{prefix}{name}"] for name in NEW_TABLES]
    metadata.create_all(bind, tables=tables, checkfirst=False)

    if schema:
        _enable_rls(schema)


def downgrade():
    bind = op.get_bind()
    schema = op.get_context().version_table_schema
    for table in reversed(NEW_TABLES):
        op.drop_table(table, schema=schema)
    op.drop_index("ix_interactions_workspace_timestamp", table_name="interactions", schema=schema)
    if bind.dialect.name == "sqlite":
        op.drop_index("uq_interactions_id_workspace_deal", table_name="interactions", schema=schema)
        _sqlite_rebuild_profiles(bind, include_check=False)
    else:
        op.drop_constraint("uq_interactions_id_workspace_deal", "interactions", type_="unique", schema=schema)
        op.drop_constraint("ck_profiles_role", "profiles", type_="check", schema=schema)
    op.drop_column("workspaces", "timezone", schema=schema)
