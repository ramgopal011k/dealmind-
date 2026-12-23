"""Table definitions for the workspace migrations and current schema."""

from sqlalchemy import (
    JSON, Boolean, CheckConstraint, Column, Date, DateTime, ForeignKey, ForeignKeyConstraint,
    Index, Integer, MetaData, Numeric, PrimaryKeyConstraint, String, Table, Text,
    UniqueConstraint, Uuid, text, true,
)


ROLE_CHECK = "role IN ('owner', 'manager', 'rep')"
SIGNAL_SEVERITY_CHECK = "severity IN ('low', 'medium', 'high')"
SIGNAL_STATUS_CHECK = "status IN ('open', 'resolved', 'dismissed')"
BRIEF_MODE_CHECK = "generation_mode IN ('ai', 'deterministic')"
BRIEF_STATUS_CHECK = "status IN ('ready', 'updating', 'stale')"
COMMITMENT_DIRECTION_CHECK = "direction IN ('ours', 'theirs')"
COMMITMENT_STATUS_CHECK = "status IN ('open', 'done', 'dismissed')"


def workspace_schema(
    schema: str | None, *, suffix: str = "", auth_foreign_key: bool = False,
    include_signals: bool = False, include_contacts: bool = False,
    include_commitments: bool = False,
) -> MetaData:
    metadata = MetaData(schema=schema)
    workspace_args = [
        Column("id", Uuid, primary_key=True),
        Column("name", String(200), nullable=False),
    ]
    if include_signals:
        workspace_args.append(Column("timezone", String(64), nullable=False, server_default="UTC"))
    workspace_args.append(Column("created_at", DateTime(timezone=True), nullable=False))
    workspaces = Table("workspaces", metadata, *workspace_args)
    profile_id = Column("id", Uuid, primary_key=True)
    if auth_foreign_key:
        auth_users = Table("users", metadata, Column("id", Uuid, primary_key=True), schema="auth")
        profile_id.append_foreign_key(ForeignKey(auth_users.c.id, ondelete="CASCADE"))
    profile_args = [
        Column("workspace_id", ForeignKey(workspaces.c.id), nullable=False),
        Column("email", String(320), nullable=False),
        Column("full_name", String(200), nullable=False),
        Column("role", String(32), nullable=False),
        Column("active", Boolean, nullable=False, server_default=true()),
        Column("created_at", DateTime(timezone=True), nullable=False),
        UniqueConstraint("id", "workspace_id", name="uq_profiles_id_workspace"),
        Index("ix_profiles_workspace_id", "workspace_id"),
    ]
    if include_signals:
        profile_args.append(CheckConstraint(ROLE_CHECK, name="ck_profiles_role"))
    profiles = Table("profiles", metadata, profile_id, *profile_args)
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
    interaction_args = [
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
    ]
    if include_signals:
        interaction_args.extend([
            UniqueConstraint("id", "workspace_id", "deal_id", name="uq_interactions_id_workspace_deal"),
            Index("ix_interactions_workspace_timestamp", "workspace_id", "timestamp"),
        ])
    interactions = Table(f"interactions{suffix}", metadata, *interaction_args)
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
    if include_signals:
        Table(
            "concerns", metadata,
            Column("id", Uuid, primary_key=True),
            Column("workspace_id", ForeignKey(workspaces.c.id), nullable=False),
            Column("deal_id", Uuid, nullable=False),
            Column("label", String(200), nullable=False),
            Column("detail", Text, nullable=False),
            Column("category", String(80), nullable=False),
            Column("severity", String(32), nullable=False),
            Column("status", String(32), nullable=False, server_default="open"),
            Column("quote", Text, nullable=False),
            Column("source_interaction_id", Uuid, nullable=False),
            Column("owner_id", Uuid),
            Column("due_date", Date),
            Column("fingerprint", String(128), nullable=False),
            Column("created_at", DateTime(timezone=True), nullable=False),
            Column("updated_at", DateTime(timezone=True), nullable=False),
            UniqueConstraint(
                "workspace_id", "deal_id", "fingerprint",
                name="uq_concerns_workspace_deal_fingerprint",
            ),
            ForeignKeyConstraint(
                ("deal_id", "workspace_id"), (deals.c.id, deals.c.workspace_id),
                name="fk_concerns_deal_workspace",
            ),
            ForeignKeyConstraint(
                ("source_interaction_id", "workspace_id", "deal_id"),
                (interactions.c.id, interactions.c.workspace_id, interactions.c.deal_id),
                name="fk_concerns_interaction_workspace_deal",
            ),
            ForeignKeyConstraint(
                ("owner_id", "workspace_id"), (profiles.c.id, profiles.c.workspace_id),
                name="fk_concerns_owner_workspace",
            ),
            CheckConstraint(SIGNAL_SEVERITY_CHECK, name="ck_concerns_severity"),
            CheckConstraint(SIGNAL_STATUS_CHECK, name="ck_concerns_status"),
            Index("ix_concerns_workspace_deal_status", "workspace_id", "deal_id", "status"),
            Index("ix_concerns_workspace_status", "workspace_id", "status"),
        )
        Table(
            "objections", metadata,
            Column("id", Uuid, primary_key=True),
            Column("workspace_id", ForeignKey(workspaces.c.id), nullable=False),
            Column("deal_id", Uuid, nullable=False),
            Column("label", String(200), nullable=False),
            Column("detail", Text, nullable=False),
            Column("severity", String(32), nullable=False),
            Column("status", String(32), nullable=False, server_default="open"),
            Column("quote", Text, nullable=False),
            Column("source_interaction_id", Uuid, nullable=False),
            Column("owner_id", Uuid),
            Column("due_date", Date),
            Column("fingerprint", String(128), nullable=False),
            Column("created_at", DateTime(timezone=True), nullable=False),
            Column("updated_at", DateTime(timezone=True), nullable=False),
            UniqueConstraint(
                "workspace_id", "deal_id", "fingerprint",
                name="uq_objections_workspace_deal_fingerprint",
            ),
            ForeignKeyConstraint(
                ("deal_id", "workspace_id"), (deals.c.id, deals.c.workspace_id),
                name="fk_objections_deal_workspace",
            ),
            ForeignKeyConstraint(
                ("source_interaction_id", "workspace_id", "deal_id"),
                (interactions.c.id, interactions.c.workspace_id, interactions.c.deal_id),
                name="fk_objections_interaction_workspace_deal",
            ),
            ForeignKeyConstraint(
                ("owner_id", "workspace_id"), (profiles.c.id, profiles.c.workspace_id),
                name="fk_objections_owner_workspace",
            ),
            CheckConstraint(SIGNAL_SEVERITY_CHECK, name="ck_objections_severity"),
            CheckConstraint(SIGNAL_STATUS_CHECK, name="ck_objections_status"),
            Index("ix_objections_workspace_deal_status", "workspace_id", "deal_id", "status"),
            Index("ix_objections_workspace_status", "workspace_id", "status"),
        )
        Table(
            "briefs", metadata,
            Column("deal_id", Uuid, primary_key=True),
            Column("workspace_id", ForeignKey(workspaces.c.id), nullable=False),
            Column("content", JSON, nullable=False),
            Column("source_latest_interaction_id", Uuid),
            Column("source_interaction_count", Integer, nullable=False, server_default="0"),
            Column("generation_mode", String(32), nullable=False),
            Column("status", String(32), nullable=False, server_default="ready"),
            Column("generated_at", DateTime(timezone=True), nullable=False),
            Column("updated_at", DateTime(timezone=True), nullable=False),
            ForeignKeyConstraint(
                ("deal_id", "workspace_id"), (deals.c.id, deals.c.workspace_id),
                name="fk_briefs_deal_workspace",
            ),
            ForeignKeyConstraint(
                ("source_latest_interaction_id", "workspace_id", "deal_id"),
                (interactions.c.id, interactions.c.workspace_id, interactions.c.deal_id),
                name="fk_briefs_interaction_workspace_deal",
            ),
            CheckConstraint("source_interaction_count >= 0", name="ck_briefs_source_count"),
            CheckConstraint(BRIEF_MODE_CHECK, name="ck_briefs_generation_mode"),
            CheckConstraint(BRIEF_STATUS_CHECK, name="ck_briefs_status"),
            Index("ix_briefs_workspace_id", "workspace_id"),
        )
        Table(
            "ai_usage", metadata,
            Column("workspace_id", ForeignKey(workspaces.c.id), primary_key=True, nullable=False),
            Column("user_id", Uuid, primary_key=True, nullable=False),
            Column("usage_date", Date, primary_key=True, nullable=False),
            Column("ask_count", Integer, nullable=False, server_default="0"),
            Column("auto_brief_count", Integer, nullable=False, server_default="0"),
            Column("manual_brief_count", Integer, nullable=False, server_default="0"),
            Column("updated_at", DateTime(timezone=True), nullable=False),
            ForeignKeyConstraint(
                ("user_id", "workspace_id"), (profiles.c.id, profiles.c.workspace_id),
                name="fk_ai_usage_profile_workspace",
            ),
            CheckConstraint("ask_count >= 0", name="ck_ai_usage_ask_count"),
            CheckConstraint("auto_brief_count >= 0", name="ck_ai_usage_auto_brief_count"),
            CheckConstraint("manual_brief_count >= 0", name="ck_ai_usage_manual_brief_count"),
            Index("ix_ai_usage_workspace_date", "workspace_id", "usage_date"),
        )
        Table(
            "deal_events", metadata,
            Column("id", Uuid, primary_key=True),
            Column("workspace_id", ForeignKey(workspaces.c.id), nullable=False),
            Column("deal_id", Uuid, nullable=False),
            Column("field", String(40), nullable=False),
            Column("old_value", Text),
            Column("new_value", Text),
            Column("changed_by", Uuid),
            Column("created_at", DateTime(timezone=True), nullable=False),
            ForeignKeyConstraint(
                ("deal_id", "workspace_id"), (deals.c.id, deals.c.workspace_id),
                name="fk_deal_events_deal_workspace",
            ),
            ForeignKeyConstraint(
                ("changed_by", "workspace_id"), (profiles.c.id, profiles.c.workspace_id),
                name="fk_deal_events_profile_workspace",
            ),
            CheckConstraint(
                "field IN ('stage', 'deal_value', 'status', 'owner_id')",
                name="ck_deal_events_field",
            ),
            Index("ix_deal_events_workspace_deal_created", "workspace_id", "deal_id", "created_at"),
        )
    if include_contacts:
        contacts = Table(
            "contacts", metadata,
            Column("id", Uuid, primary_key=True),
            Column("workspace_id", ForeignKey(workspaces.c.id), nullable=False),
            Column("name", String(200), nullable=False),
            Column("normalized_name", String(200), nullable=False),
            Column("email", String(320)),
            Column("company_name", String(200)),
            Column("normalized_company", String(200)),
            Column("title", String(200)),
            Column("phone", String(80)),
            Column("created_at", DateTime(timezone=True), nullable=False),
            Column("updated_at", DateTime(timezone=True), nullable=False),
            UniqueConstraint("id", "workspace_id", name="uq_contacts_id_workspace"),
            Index("ix_contacts_workspace_id", "workspace_id"),
            Index(
                "ix_contacts_workspace_email",
                "workspace_id", "email",
                unique=True,
                sqlite_where=text("email IS NOT NULL"),
                postgresql_where=text("email IS NOT NULL"),
            ),
            Index(
                "ix_contacts_workspace_name_company",
                "workspace_id", "normalized_name", "normalized_company",
            ),
        )
        Table(
            "deal_contacts", metadata,
            Column("workspace_id", ForeignKey(workspaces.c.id), nullable=False),
            Column("deal_id", Uuid, nullable=False),
            Column("contact_id", Uuid, nullable=False),
            Column("role", String(120)),
            Column("created_at", DateTime(timezone=True), nullable=False),
            PrimaryKeyConstraint("workspace_id", "deal_id", "contact_id", name="pk_deal_contacts"),
            ForeignKeyConstraint(
                ("deal_id", "workspace_id"), (deals.c.id, deals.c.workspace_id),
                name="fk_deal_contacts_deal_workspace",
            ),
            ForeignKeyConstraint(
                ("contact_id", "workspace_id"), (contacts.c.id, contacts.c.workspace_id),
                name="fk_deal_contacts_contact_workspace",
            ),
            Index("ix_deal_contacts_workspace_deal", "workspace_id", "deal_id"),
            Index("ix_deal_contacts_workspace_contact", "workspace_id", "contact_id"),
        )
    if include_commitments:
        if not include_signals or not include_contacts:
            raise ValueError("include_commitments requires include_signals and include_contacts")
        Table(
            "commitments", metadata,
            Column("id", Uuid, primary_key=True),
            Column("workspace_id", ForeignKey(workspaces.c.id), nullable=False),
            Column("deal_id", Uuid, nullable=False),
            Column("direction", String(16), nullable=False),
            Column("status", String(32), nullable=False, server_default="open"),
            Column("label", String(200), nullable=False),
            Column("detail", Text, nullable=False),
            Column("quote", Text, nullable=False),
            Column("source_interaction_id", Uuid, nullable=False),
            Column("owner_id", Uuid),
            Column("contact_id", Uuid),
            Column("due_date", Date),
            Column("fingerprint", String(128), nullable=False),
            Column("created_at", DateTime(timezone=True), nullable=False),
            Column("updated_at", DateTime(timezone=True), nullable=False),
            UniqueConstraint(
                "workspace_id", "deal_id", "fingerprint",
                name="uq_commitments_workspace_deal_fingerprint",
            ),
            ForeignKeyConstraint(
                ("deal_id", "workspace_id"), (deals.c.id, deals.c.workspace_id),
                name="fk_commitments_deal_workspace",
            ),
            ForeignKeyConstraint(
                ("source_interaction_id", "workspace_id", "deal_id"),
                (interactions.c.id, interactions.c.workspace_id, interactions.c.deal_id),
                name="fk_commitments_interaction_workspace_deal",
            ),
            ForeignKeyConstraint(
                ("owner_id", "workspace_id"), (profiles.c.id, profiles.c.workspace_id),
                name="fk_commitments_owner_workspace",
            ),
            ForeignKeyConstraint(
                ("contact_id", "workspace_id"), (contacts.c.id, contacts.c.workspace_id),
                name="fk_commitments_contact_workspace",
            ),
            CheckConstraint(COMMITMENT_DIRECTION_CHECK, name="ck_commitments_direction"),
            CheckConstraint(COMMITMENT_STATUS_CHECK, name="ck_commitments_status"),
            Index("ix_commitments_workspace_deal_status", "workspace_id", "deal_id", "status"),
            Index("ix_commitments_workspace_status_due", "workspace_id", "status", "due_date"),
        )
    return metadata
