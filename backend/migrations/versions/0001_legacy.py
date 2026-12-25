"""Baseline the existing DealMind tables."""

from alembic import op
import sqlalchemy as sa


revision = "0001_legacy"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    schema = op.get_context().version_table_schema
    inspector = sa.inspect(bind)
    expected = {
        "deals": {"id", "company_name", "deal_value", "stage", "status", "created_at"},
        "interactions": {
            "id", "deal_id", "interaction_type", "title", "content", "timestamp", "memory_sync_status",
        },
        "memory_banks": {"deal_id", "bank_id"},
    }
    existing = {name for name in expected if inspector.has_table(name, schema=schema)}
    if existing:
        if existing != expected.keys():
            raise RuntimeError("The database contains an incomplete legacy DealMind schema.")
        for name, expected_columns in expected.items():
            columns = {column["name"]: column["type"] for column in inspector.get_columns(name, schema=schema)}
            id_column = "deal_id" if name == "memory_banks" else "id"
            if columns.keys() != expected_columns or not isinstance(columns[id_column], sa.Integer):
                raise RuntimeError(f"The existing {name} table does not match the legacy baseline.")
        return

    deal_ref = f"{schema}.deals.id" if schema else "deals.id"
    op.create_table(
        "deals",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("company_name", sa.String(200), nullable=False),
        sa.Column("deal_value", sa.Numeric(12, 2), nullable=False),
        sa.Column("stage", sa.String(80), nullable=False),
        sa.Column("status", sa.String(80), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        schema=schema,
    )
    op.create_table(
        "interactions",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("deal_id", sa.Integer, sa.ForeignKey(deal_ref), nullable=False),
        sa.Column("interaction_type", sa.String(80), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("content", sa.Text, nullable=False),
        sa.Column("timestamp", sa.DateTime(timezone=True), nullable=False),
        sa.Column("memory_sync_status", sa.String(32), nullable=False),
        schema=schema,
    )
    op.create_index("ix_interactions_deal_id_id", "interactions", ["deal_id", "id"], schema=schema)
    op.create_table(
        "memory_banks",
        sa.Column("deal_id", sa.Integer, sa.ForeignKey(deal_ref), primary_key=True),
        sa.Column("bank_id", sa.String(64), nullable=False, unique=True),
        schema=schema,
    )


def downgrade():
    raise RuntimeError("Restore a database backup to undo the baseline safely.")
