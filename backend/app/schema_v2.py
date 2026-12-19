"""The frozen table definitions for the initial workspace migration."""

from sqlalchemy import (
    Boolean, CheckConstraint, Column, DateTime, ForeignKey, ForeignKeyConstraint, Index,
    Integer, MetaData, Numeric, String, Table, Text, UniqueConstraint, Uuid, true,
)


def workspace_schema(
    schema: str | None, *, suffix: str = "", auth_foreign_key: bool = False
) -> MetaData:
    metadata = MetaData(schema=schema)
    workspaces = Table(
        "workspaces", metadata,
        Column("id", Uuid, primary_key=True),
        Column("name", String(200), nullable=False),
        Column("created_at", DateTime(timezone=True), nullable=False),
    )
    profile_id = Column("id", Uuid, primary_key=True)
    if auth_foreign_key:
        auth_users = Table("users", metadata, Column("id", Uuid, primary_key=True), schema="auth")
        profile_id.append_foreign_key(ForeignKey(auth_users.c.id, ondelete="CASCADE"))
    profiles = Table(
        "profiles", metadata, profile_id,
        Column("workspace_id", ForeignKey(workspaces.c.id), nullable=False),
        Column("email", String(320), nullable=False),
        Column("full_name", String(200), nullable=False),
        Column("role", String(32), nullable=False),
        Column("active", Boolean, nullable=False, server_default=true()),
        Column("created_at", DateTime(timezone=True), nullable=False),
        UniqueConstraint("id", "workspace_id", name="uq_profiles_id_workspace"),
        Index("ix_profiles_workspace_id", "workspace_id"),
    )
    deals = Table(
        f"deals{suffix}", metadata,
        Column("id", Uuid, primary_key=True),
        Column("workspace_id", ForeignKey(workspaces.c.id), nullable=False),
        Column("company_name", String(200), nullable=False),
        Column("deal_value", Numeric(12, 2), nullable=False),
        Column("stage", String(80), nullable=False),
        Column("status", String(80), nullable=False),
        Column("owner_id", Uuid),
        Column("industry", String(200)),
        Column("location", String(200)),
        Column("employees", String(80)),
        Column("website", String(2048)),
        Column("summary", Text),
        Column("health_score", Integer),
        Column("created_at", DateTime(timezone=True), nullable=False),
        Column("updated_at", DateTime(timezone=True), nullable=False),
        UniqueConstraint("id", "workspace_id", name="uq_deals_id_workspace"),
        ForeignKeyConstraint(
            ("owner_id", "workspace_id"), (profiles.c.id, profiles.c.workspace_id),
            name="fk_deals_owner_workspace",
        ),
        CheckConstraint(
            "stage IN ('Discovery', 'Qualification', 'Proposal', 'Negotiation', 'Closed Won', 'Closed Lost')",
            name="ck_deals_stage",
        ),
        CheckConstraint(
            "status IN ('New', 'On Track', 'At Risk', 'Stalled', 'Won', 'Lost')",
            name="ck_deals_status",
        ),
        CheckConstraint("health_score BETWEEN 0 AND 100", name="ck_deals_health_score"),
        Index("ix_deals_workspace_id", "workspace_id"),
    )
    Table(
        f"interactions{suffix}", metadata,
        Column("id", Uuid, primary_key=True),
        Column("workspace_id", ForeignKey(workspaces.c.id), nullable=False),
        Column("deal_id", Uuid, nullable=False),
        Column("interaction_type", String(80), nullable=False),
        Column("title", String(200), nullable=False),
        Column("content", Text, nullable=False),
        Column("timestamp", DateTime(timezone=True), nullable=False),
        Column("created_at", DateTime(timezone=True), nullable=False),
        Column("memory_sync_status", String(32), nullable=False),
        Column("legacy_id", Integer),
        ForeignKeyConstraint(
            ("deal_id", "workspace_id"), (deals.c.id, deals.c.workspace_id),
            name="fk_interactions_deal_workspace",
        ),
        CheckConstraint(
            "interaction_type IN ('note', 'call', 'email', 'meeting')",
            name="ck_interactions_type",
        ),
        Index("ix_interactions_workspace_deal", "workspace_id", "deal_id"),
    )
    Table(
        f"memory_banks{suffix}", metadata,
        Column("deal_id", Uuid, primary_key=True),
        Column("workspace_id", ForeignKey(workspaces.c.id), nullable=False),
        Column("bank_id", String(64), nullable=False, unique=True),
        ForeignKeyConstraint(
            ("deal_id", "workspace_id"), (deals.c.id, deals.c.workspace_id),
            name="fk_memory_banks_deal_workspace",
        ),
        Index("ix_memory_banks_workspace_id", "workspace_id"),
    )
    return metadata
