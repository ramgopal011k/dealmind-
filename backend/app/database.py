from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import Depends, Request
from sqlalchemy import create_engine, delete, event, func, insert, or_, select, text, update
from sqlalchemy.engine import URL, make_url
from sqlalchemy.exc import IntegrityError

from .auth import AccountDependency, VerifiedUser
from .config import BACKEND_DIR, Settings
from .schema_v2 import workspace_schema
from .schemas.account import Account
from .schemas.commitment import CommitmentRecord, CommitmentStatus, CommitmentUpdate
from .schemas.contact import (
    Contact, ContactCreate, ContactUpdate, DealContact, DealContactLink,
    normalize_email, normalize_text,
)
from .schemas.deal import Deal, DealCreate, DealUpdate, utc_timestamp
from .schemas.interaction import Interaction, InteractionCreate, MemorySyncStatus
from .schemas.portfolio import RecentInteraction
from .schemas.signal import ConcernRecord, ConcernUpdate, ObjectionRecord, ObjectionUpdate, SignalStatus


class InvalidOwnerError(ValueError):
    """Raised when an owner_id does not belong to the active workspace."""


class InvalidContactError(ValueError):
    """Raised when a contact_id does not belong to the active workspace."""


class DuplicateContactEmailError(ValueError):
    """Raised when updating a contact's email would collide with another contact in the workspace."""


@dataclass(frozen=True)
class DealInteractionStats:
    interaction_count: int
    last_interaction_at: datetime


class Database:
    def __init__(self, settings: Settings):
        self.schema = None
        if settings.supabase_db_url:
            url = make_url(settings.supabase_db_url.get_secret_value())
            if url.get_backend_name() not in {"postgres", "postgresql"}:
                raise ValueError("SUPABASE_DB_URL must be a PostgreSQL connection string")
            url = url.set(drivername="postgresql+psycopg").update_query_dict(
                {"sslmode": url.query.get("sslmode", "require")}
            )
            self.schema = settings.supabase_db_schema
            self.engine = create_engine(url, pool_pre_ping=True, hide_parameters=True)
        else:
            path = BACKEND_DIR / settings.sqlite_path
            path.parent.mkdir(parents=True, exist_ok=True)
            self.engine = create_engine(
                URL.create("sqlite", database=str(path)), hide_parameters=True
            )
            event.listen(self.engine, "connect", self._enable_foreign_keys)

        self.metadata = workspace_schema(
            self.schema,
            auth_foreign_key=bool(self.schema),
            include_signals=True,
            include_contacts=True,
            include_commitments=True,
        )
        prefix = f"{self.schema}." if self.schema else ""
        self.workspaces = self.metadata.tables[f"{prefix}workspaces"]
        self.profiles = self.metadata.tables[f"{prefix}profiles"]
        self.deals = self.metadata.tables[f"{prefix}deals"]
        self.interactions = self.metadata.tables[f"{prefix}interactions"]
        self.memory_banks = self.metadata.tables[f"{prefix}memory_banks"]
        self.concerns = self.metadata.tables[f"{prefix}concerns"]
        self.objections = self.metadata.tables[f"{prefix}objections"]
        self.briefs = self.metadata.tables[f"{prefix}briefs"]
        self.ai_usage = self.metadata.tables[f"{prefix}ai_usage"]
        self.deal_events = self.metadata.tables[f"{prefix}deal_events"]
        self.contacts = self.metadata.tables[f"{prefix}contacts"]
        self.deal_contacts = self.metadata.tables[f"{prefix}deal_contacts"]
        self.commitments = self.metadata.tables[f"{prefix}commitments"]

    @staticmethod
    def _enable_foreign_keys(connection, _record):
        connection.execute("PRAGMA foreign_keys = ON")

    def list_all_workspace_ids(self) -> list[UUID]:
        with self.engine.connect() as connection:
            return list(connection.scalars(select(self.workspaces.c.id).order_by(self.workspaces.c.created_at)))

    def active_account(self, user_id: UUID) -> Account | None:
        with self.engine.connect() as connection:
            row = connection.execute(
                select(
                    self.profiles.c.id, self.profiles.c.workspace_id,
                    self.workspaces.c.name.label("workspace_name"),
                    self.workspaces.c.timezone.label("workspace_timezone"),
                    self.profiles.c.email,
                    self.profiles.c.full_name, self.profiles.c.role,
                )
                .join(self.workspaces, self.workspaces.c.id == self.profiles.c.workspace_id)
                .where(self.profiles.c.id == user_id, self.profiles.c.active.is_(True))
            ).mappings().one_or_none()
            return Account.model_validate(row) if row is not None else None

    def provision_account(self, user: VerifiedUser, *, timezone: str = "UTC") -> Account | None:
        if not user.email or "@" not in user.email:
            return None
        email = user.email.strip()[:320]
        full_name = (user.full_name or email.split("@", 1)[0]).strip()[:200] or "DealMind user"
        workspace_name = (user.company_name or f"{full_name}'s workspace").strip()[:200]

        with self.engine.connect() as connection:
            existing = connection.execute(
                select(self.profiles.c.id, self.profiles.c.active)
                .where(self.profiles.c.id == user.id)
            ).mappings().one_or_none()
        if existing is not None:
            return self.active_account(user.id) if existing["active"] else None

        now = datetime.now(UTC)
        workspace_id = uuid4()
        try:
            with self.engine.begin() as connection:
                # Hosted signup must match a confirmed, non-anonymous Auth identity.
                if self.schema and not connection.scalar(text("""
                    SELECT 1 FROM auth.users
                    WHERE id = :uid AND lower(email) = lower(:email)
                      AND email_confirmed_at IS NOT NULL AND NOT is_anonymous
                      AND deleted_at IS NULL
                """), {"uid": user.id, "email": email}):
                    return None
                connection.execute(insert(self.workspaces).values(
                    id=workspace_id, name=workspace_name, timezone=timezone, created_at=now,
                ))
                connection.execute(insert(self.profiles).values(
                    id=user.id,
                    workspace_id=workspace_id,
                    email=email,
                    full_name=full_name,
                    role="owner",
                    active=True,
                    created_at=now,
                ))
        except IntegrityError:
            # Another request may have provisioned this user concurrently.
            return self.active_account(user.id)
        return Account(
            id=user.id,
            workspace_id=workspace_id,
            workspace_name=workspace_name,
            workspace_timezone=timezone,
            email=email,
            full_name=full_name,
            role="owner",
        )

    def update_workspace_timezone(self, workspace_id: UUID, timezone: str) -> None:
        with self.engine.begin() as connection:
            connection.execute(
                update(self.workspaces)
                .where(self.workspaces.c.id == workspace_id)
                .values(timezone=timezone)
            )


TRACKED_DEAL_EVENT_FIELDS = ("stage", "deal_value", "status", "owner_id")


def _serialize_deal_event_value(field: str, value) -> str | None:
    if value is None:
        return None
    if field == "deal_value":
        return str(Decimal(str(value)).quantize(Decimal("0.01")))
    return str(value)


class WorkspaceDatabase:
    def __init__(self, database: Database, workspace_id: UUID):
        self.workspace_id = workspace_id
        self.engine = database.engine
        self.workspaces = database.workspaces
        self.profiles = database.profiles
        self.deals = database.deals
        self.interactions = database.interactions
        self.memory_banks = database.memory_banks
        self.concerns = database.concerns
        self.objections = database.objections
        self.briefs = database.briefs
        self.ai_usage = database.ai_usage
        self.deal_events = database.deal_events
        self.contacts = database.contacts
        self.deal_contacts = database.deal_contacts
        self.commitments = database.commitments

    def get_workspace_timezone(self) -> str:
        with self.engine.connect() as connection:
            tz = connection.scalar(
                select(self.workspaces.c.timezone).where(self.workspaces.c.id == self.workspace_id)
            )
        return tz or "UTC"

    def list_workspace_member_names(self) -> list[str]:
        with self.engine.connect() as connection:
            rows = connection.scalars(
                select(self.profiles.c.full_name).where(
                    self.profiles.c.workspace_id == self.workspace_id,
                    self.profiles.c.active.is_(True),
                )
            ).all()
        return list(rows)

    def _deal_query(self):
        return (
            select(self.deals, self.profiles.c.full_name.label("owner_name"))
            .outerjoin(self.profiles, (
                (self.deals.c.owner_id == self.profiles.c.id)
                & (self.deals.c.workspace_id == self.profiles.c.workspace_id)
            ))
            .where(self.deals.c.workspace_id == self.workspace_id)
        )

    def list_deals(self, search: str = "") -> list[Deal]:
        query = self._deal_query()
        term = search.strip().casefold()
        if term:
            escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            pattern = f"%{escaped}%"
            query = query.where(
                or_(
                    func.lower(self.deals.c.company_name).like(pattern, escape="\\"),
                    func.lower(func.coalesce(self.profiles.c.full_name, "")).like(
                        pattern, escape="\\"
                    ),
                )
            )
        with self.engine.connect() as connection:
            rows = connection.execute(
                query.order_by(self.deals.c.created_at.desc(), self.deals.c.id.desc())
            )
            return [Deal.model_validate(row) for row in rows.mappings()]

    def create_deal(self, deal: DealCreate) -> Deal | None:
        now = datetime.now(UTC)
        with self.engine.begin() as connection:
            owner_name = None
            if deal.owner_id is not None:
                owner_name = connection.scalar(select(self.profiles.c.full_name).where(
                    self.profiles.c.workspace_id == self.workspace_id,
                    self.profiles.c.id == deal.owner_id,
                ))
                if owner_name is None:
                    return None
            row = connection.execute(
                insert(self.deals)
                .values(
                    **deal.model_dump(), id=uuid4(), workspace_id=self.workspace_id,
                    created_at=now, updated_at=now,
                )
                .returning(self.deals)
            ).mappings().one()
            return Deal.model_validate({**row, "owner_name": owner_name})

    def get_deal(self, deal_id: UUID) -> Deal | None:
        with self.engine.connect() as connection:
            row = connection.execute(
                self._deal_query().where(self.deals.c.id == deal_id)
            ).mappings().one_or_none()
            return Deal.model_validate(row) if row is not None else None

    def _require_owner_name(self, connection, owner_id: UUID | None) -> str | None:
        if owner_id is None:
            return None
        owner_name = connection.scalar(
            select(self.profiles.c.full_name).where(
                self.profiles.c.workspace_id == self.workspace_id,
                self.profiles.c.id == owner_id,
            )
        )
        if owner_name is None:
            raise InvalidOwnerError("Owner must belong to this workspace")
        return owner_name

    def update_deal(
        self, deal_id: UUID, changes: DealUpdate, *, changed_by: UUID | None = None
    ) -> Deal | None:
        updates = changes.model_dump(exclude_unset=True)
        with self.engine.begin() as connection:
            existing = connection.execute(
                self._deal_query().where(self.deals.c.id == deal_id)
            ).mappings().one_or_none()
            if existing is None:
                return None
            if not updates:
                return Deal.model_validate(existing)
            owner_name = existing["owner_name"]
            if "owner_id" in updates:
                owner_name = self._require_owner_name(connection, updates["owner_id"])
            now = datetime.now(UTC)
            updates["updated_at"] = now
            row = connection.execute(
                update(self.deals)
                .where(
                    self.deals.c.id == deal_id,
                    self.deals.c.workspace_id == self.workspace_id,
                )
                .values(**updates)
                .returning(self.deals)
            ).mappings().one()
            events = []
            for field in TRACKED_DEAL_EVENT_FIELDS:
                if field not in changes.model_fields_set:
                    continue
                old_val = _serialize_deal_event_value(field, existing[field])
                new_val = _serialize_deal_event_value(field, row[field])
                if old_val != new_val:
                    events.append({
                        "id": uuid4(),
                        "workspace_id": self.workspace_id,
                        "deal_id": deal_id,
                        "field": field,
                        "old_value": old_val,
                        "new_value": new_val,
                        "changed_by": changed_by,
                        "created_at": now,
                    })
            if events:
                connection.execute(insert(self.deal_events), events)
            return Deal.model_validate({**row, "owner_name": owner_name})

    def list_deal_events(self, deal_id: UUID) -> list[dict]:
        with self.engine.connect() as connection:
            rows = connection.execute(
                select(self.deal_events)
                .where(
                    self.deal_events.c.workspace_id == self.workspace_id,
                    self.deal_events.c.deal_id == deal_id,
                )
                .order_by(self.deal_events.c.created_at.asc(), self.deal_events.c.id.asc())
            )
            return [dict(row) for row in rows.mappings()]

    def _interaction_query(self):
        return select(self.interactions).where(
            self.interactions.c.workspace_id == self.workspace_id
        ).order_by(
            self.interactions.c.legacy_id.asc().nulls_last(),
            self.interactions.c.created_at,
            self.interactions.c.id,
        )

    def list_interactions(self, deal_id: UUID) -> list[Interaction]:
        with self.engine.connect() as connection:
            rows = connection.execute(
                self._interaction_query().where(self.interactions.c.deal_id == deal_id)
            )
            return [Interaction.model_validate(row) for row in rows.mappings()]

    def list_portfolio_interactions(self) -> list[Interaction]:
        with self.engine.connect() as connection:
            rows = connection.execute(self._interaction_query())
            return [Interaction.model_validate(row) for row in rows.mappings()]

    def interaction_stats_by_deal(self) -> dict[UUID, DealInteractionStats]:
        with self.engine.connect() as connection:
            rows = connection.execute(
                select(
                    self.interactions.c.deal_id,
                    func.count(self.interactions.c.id).label("interaction_count"),
                    func.max(self.interactions.c.timestamp).label("last_interaction_at"),
                )
                .where(self.interactions.c.workspace_id == self.workspace_id)
                .group_by(self.interactions.c.deal_id)
            )
            stats: dict[UUID, DealInteractionStats] = {}
            for deal_id, count, last_at in rows:
                if last_at is None:
                    continue
                if isinstance(last_at, str):
                    last_at = datetime.fromisoformat(last_at)
                stats[deal_id] = DealInteractionStats(
                    interaction_count=int(count),
                    last_interaction_at=utc_timestamp(last_at),
                )
            return stats

    def count_recent_interactions(self, since: datetime) -> int:
        with self.engine.connect() as connection:
            return int(
                connection.scalar(
                    select(func.count(self.interactions.c.id)).where(
                        self.interactions.c.workspace_id == self.workspace_id,
                        self.interactions.c.timestamp >= since.astimezone(UTC),
                    )
                )
                or 0
            )

    def recent_interactions(self, limit: int = 6) -> list[RecentInteraction]:
        with self.engine.connect() as connection:
            rows = connection.execute(
                select(self.interactions, self.deals.c.company_name)
                .join(
                    self.deals,
                    (self.interactions.c.deal_id == self.deals.c.id)
                    & (self.interactions.c.workspace_id == self.deals.c.workspace_id),
                )
                .where(self.interactions.c.workspace_id == self.workspace_id)
                .order_by(self.interactions.c.timestamp.desc(), self.interactions.c.id.desc())
                .limit(limit)
            )
            return [RecentInteraction.model_validate(row) for row in rows.mappings()]

    def memory_status_counts(self) -> dict[str, int]:
        with self.engine.connect() as connection:
            rows = connection.execute(
                select(
                    self.interactions.c.memory_sync_status,
                    func.count(self.interactions.c.id),
                )
                .where(self.interactions.c.workspace_id == self.workspace_id)
                .group_by(self.interactions.c.memory_sync_status)
            )
            return {status: int(count) for status, count in rows}

    def get_brief_generated_at(self, deal_id: UUID) -> datetime | None:
        with self.engine.connect() as connection:
            return connection.scalar(
                select(self.briefs.c.generated_at).where(
                    self.briefs.c.workspace_id == self.workspace_id,
                    self.briefs.c.deal_id == deal_id,
                )
            )

    def create_transcript_interaction(
        self,
        deal_id: UUID,
        *,
        interaction_type: str,
        title: str,
        content: str,
        memory_sync_status: MemorySyncStatus,
        date: datetime | None = None,
    ) -> Interaction:
        now = datetime.now(UTC)
        with self.engine.begin() as connection:
            row = connection.execute(
                insert(self.interactions)
                .values(
                    id=uuid4(),
                    workspace_id=self.workspace_id,
                    deal_id=deal_id,
                    interaction_type=interaction_type,
                    title=title,
                    content=content,
                    timestamp=date or now,
                    created_at=now,
                    memory_sync_status=memory_sync_status,
                )
                .returning(self.interactions)
            ).mappings().one()
            return Interaction.model_validate(row)

    def create_interaction(
        self, deal_id: UUID, interaction: InteractionCreate, memory_sync_status: MemorySyncStatus
    ) -> Interaction:
        now = datetime.now(UTC)
        timestamp = interaction.date or now
        with self.engine.begin() as connection:
            row = connection.execute(
                insert(self.interactions)
                .values(
                    **interaction.model_dump(exclude={"date"}), id=uuid4(),
                    workspace_id=self.workspace_id, deal_id=deal_id, created_at=now,
                    timestamp=timestamp.astimezone(UTC), memory_sync_status=memory_sync_status,
                )
                .returning(self.interactions)
            ).mappings().one()
            return Interaction.model_validate(row)

    def update_memory_status(self, interaction_id: UUID, status: MemorySyncStatus) -> Interaction:
        with self.engine.begin() as connection:
            row = connection.execute(
                update(self.interactions)
                .where(
                    self.interactions.c.id == interaction_id,
                    self.interactions.c.workspace_id == self.workspace_id,
                )
                .values(memory_sync_status=status)
                .returning(self.interactions)
            ).mappings().one()
            return Interaction.model_validate(row)

    def _signal_query(self, table):
        return (
            select(table, self.profiles.c.full_name.label("owner_name"))
            .outerjoin(self.profiles, (
                (table.c.owner_id == self.profiles.c.id)
                & (table.c.workspace_id == self.profiles.c.workspace_id)
            ))
            .where(table.c.workspace_id == self.workspace_id)
        )

    def _update_signal(self, table, model, deal_id: UUID, signal_id: UUID, changes):
        updates = changes.model_dump(exclude_unset=True)
        with self.engine.begin() as connection:
            existing = connection.execute(
                self._signal_query(table).where(
                    table.c.id == signal_id,
                    table.c.deal_id == deal_id,
                )
            ).mappings().one_or_none()
            if existing is None:
                return None
            if not updates:
                return model.model_validate(existing)
            owner_name = existing["owner_name"]
            if "owner_id" in updates:
                owner_name = self._require_owner_name(connection, updates["owner_id"])
            updates["updated_at"] = datetime.now(UTC)
            row = connection.execute(
                update(table)
                .where(
                    table.c.id == signal_id,
                    table.c.deal_id == deal_id,
                    table.c.workspace_id == self.workspace_id,
                )
                .values(**updates)
                .returning(table)
            ).mappings().one()
            return model.model_validate({**row, "owner_name": owner_name})

    def list_concerns(
        self, deal_id: UUID | None = None, *, status: SignalStatus | None = None
    ) -> list[ConcernRecord]:
        query = self._signal_query(self.concerns)
        if deal_id is not None:
            query = query.where(self.concerns.c.deal_id == deal_id)
        if status is not None:
            query = query.where(self.concerns.c.status == status)
        query = query.order_by(self.concerns.c.created_at, self.concerns.c.id)
        with self.engine.connect() as connection:
            rows = connection.execute(query)
            return [ConcernRecord.model_validate(row) for row in rows.mappings()]

    def list_objections(
        self, deal_id: UUID | None = None, *, status: SignalStatus | None = None
    ) -> list[ObjectionRecord]:
        query = self._signal_query(self.objections)
        if deal_id is not None:
            query = query.where(self.objections.c.deal_id == deal_id)
        if status is not None:
            query = query.where(self.objections.c.status == status)
        query = query.order_by(self.objections.c.created_at, self.objections.c.id)
        with self.engine.connect() as connection:
            rows = connection.execute(query)
            return [ObjectionRecord.model_validate(row) for row in rows.mappings()]

    def update_concern(
        self, deal_id: UUID, concern_id: UUID, changes: ConcernUpdate
    ) -> ConcernRecord | None:
        return self._update_signal(self.concerns, ConcernRecord, deal_id, concern_id, changes)

    def update_objection(
        self, deal_id: UUID, objection_id: UUID, changes: ObjectionUpdate
    ) -> ObjectionRecord | None:
        return self._update_signal(self.objections, ObjectionRecord, deal_id, objection_id, changes)

    def _commitment_query(self):
        return (
            select(
                self.commitments,
                self.profiles.c.full_name.label("owner_name"),
                self.contacts.c.name.label("contact_name"),
            )
            .outerjoin(
                self.profiles,
                (self.commitments.c.owner_id == self.profiles.c.id)
                & (self.commitments.c.workspace_id == self.profiles.c.workspace_id),
            )
            .outerjoin(
                self.contacts,
                (self.commitments.c.contact_id == self.contacts.c.id)
                & (self.commitments.c.workspace_id == self.contacts.c.workspace_id),
            )
            .where(self.commitments.c.workspace_id == self.workspace_id)
        )

    def list_commitments(
        self, deal_id: UUID | None = None, status: CommitmentStatus | None = None
    ) -> list[CommitmentRecord]:
        query = self._commitment_query()
        if deal_id is not None:
            query = query.where(self.commitments.c.deal_id == deal_id)
        if status is not None:
            query = query.where(self.commitments.c.status == status)
        with self.engine.connect() as connection:
            rows = connection.execute(
                query.order_by(
                    self.commitments.c.due_date.is_(None),
                    self.commitments.c.due_date.asc(),
                    self.commitments.c.created_at.desc(),
                    self.commitments.c.id.asc(),
                )
            )
            return [CommitmentRecord.model_validate(row) for row in rows.mappings()]

    def update_commitment(
        self, deal_id: UUID, commitment_id: UUID, changes: CommitmentUpdate
    ) -> CommitmentRecord | None:
        values = changes.model_dump(exclude_unset=True)
        with self.engine.begin() as connection:
            existing = connection.execute(
                self._commitment_query().where(
                    self.commitments.c.deal_id == deal_id,
                    self.commitments.c.id == commitment_id,
                )
            ).mappings().one_or_none()
            if existing is None:
                return None
            owner_name = existing["owner_name"]
            if "owner_id" in values:
                owner_id = values["owner_id"]
                if owner_id is None:
                    owner_name = None
                else:
                    owner_name = connection.scalar(
                        select(self.profiles.c.full_name).where(
                            self.profiles.c.workspace_id == self.workspace_id,
                            self.profiles.c.id == owner_id,
                        )
                    )
                    if owner_name is None:
                        raise InvalidOwnerError("Owner must belong to this workspace")
            contact_name = existing["contact_name"]
            if "contact_id" in values:
                contact_id = values["contact_id"]
                if contact_id is None:
                    contact_name = None
                else:
                    contact_name = connection.scalar(
                        select(self.contacts.c.name).where(
                            self.contacts.c.workspace_id == self.workspace_id,
                            self.contacts.c.id == contact_id,
                        )
                    )
                    if contact_name is None:
                        raise InvalidContactError("Contact must belong to this workspace")
            if not values:
                return CommitmentRecord.model_validate(existing)
            values["updated_at"] = datetime.now(UTC)
            row = connection.execute(
                update(self.commitments)
                .where(
                    self.commitments.c.workspace_id == self.workspace_id,
                    self.commitments.c.deal_id == deal_id,
                    self.commitments.c.id == commitment_id,
                )
                .values(**values)
                .returning(self.commitments)
            ).mappings().one()
            return CommitmentRecord.model_validate(
                {**row, "owner_name": owner_name, "contact_name": contact_name}
            )

    def _find_dedup_contact(
        self,
        connection,
        *,
        email: str | None,
        normalized_name: str | None,
        normalized_company: str | None,
    ):
        if email:
            existing = connection.execute(
                select(self.contacts).where(
                    self.contacts.c.workspace_id == self.workspace_id,
                    self.contacts.c.email == email,
                )
            ).mappings().one_or_none()
            if existing is not None:
                return existing
            return None
        if normalized_name and normalized_company:
            return connection.execute(
                select(self.contacts)
                .where(
                    self.contacts.c.workspace_id == self.workspace_id,
                    self.contacts.c.normalized_name == normalized_name,
                    self.contacts.c.normalized_company == normalized_company,
                )
                .order_by(self.contacts.c.created_at.asc(), self.contacts.c.id.asc())
                .limit(1)
            ).mappings().one_or_none()
        return None

    def list_contacts(
        self, search: str = "", company_name: str | None = None
    ) -> list[Contact]:
        query = select(self.contacts).where(self.contacts.c.workspace_id == self.workspace_id)
        term = search.strip().casefold()
        if term:
            escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            pattern = f"%{escaped}%"
            query = query.where(
                or_(
                    self.contacts.c.normalized_name.like(pattern, escape="\\"),
                    func.lower(func.coalesce(self.contacts.c.email, "")).like(pattern, escape="\\"),
                    func.lower(func.coalesce(self.contacts.c.company_name, "")).like(pattern, escape="\\"),
                )
            )
        if company_name:
            norm_company = normalize_text(company_name)
            if norm_company:
                query = query.where(self.contacts.c.normalized_company == norm_company)
        with self.engine.connect() as connection:
            rows = connection.execute(
                query.order_by(self.contacts.c.normalized_name.asc(), self.contacts.c.id.asc())
            )
            return [Contact.model_validate(row) for row in rows.mappings()]

    def find_or_create_contact(self, payload: ContactCreate) -> Contact:
        now = datetime.now(UTC)
        email = normalize_email(payload.email)
        norm_name = normalize_text(payload.name) or payload.name.casefold()
        norm_company = normalize_text(payload.company_name)
        with self.engine.begin() as connection:
            existing = self._find_dedup_contact(
                connection,
                email=email,
                normalized_name=norm_name,
                normalized_company=norm_company,
            )
            if existing is not None:
                return Contact.model_validate(existing)
            try:
                with connection.begin_nested():
                    row = connection.execute(
                        insert(self.contacts)
                        .values(
                            id=uuid4(),
                            workspace_id=self.workspace_id,
                            name=payload.name,
                            normalized_name=norm_name,
                            email=email,
                            company_name=payload.company_name,
                            normalized_company=norm_company,
                            title=payload.title,
                            phone=payload.phone,
                            created_at=now,
                            updated_at=now,
                        )
                        .returning(self.contacts)
                    ).mappings().one()
                return Contact.model_validate(row)
            except IntegrityError:
                existing = self._find_dedup_contact(
                    connection,
                    email=email,
                    normalized_name=norm_name,
                    normalized_company=norm_company,
                )
                if existing is None:
                    raise
                return Contact.model_validate(existing)

    def update_contact(self, contact_id: UUID, changes: ContactUpdate) -> Contact | None:
        updates = changes.model_dump(exclude_unset=True)
        with self.engine.begin() as connection:
            existing = connection.execute(
                select(self.contacts).where(
                    self.contacts.c.workspace_id == self.workspace_id,
                    self.contacts.c.id == contact_id,
                )
            ).mappings().one_or_none()
            if existing is None:
                return None
            if not updates:
                return Contact.model_validate(existing)
            if "name" in updates:
                updates["normalized_name"] = normalize_text(updates["name"]) or updates["name"].casefold()
            if "company_name" in updates:
                updates["normalized_company"] = normalize_text(updates["company_name"])
            if "email" in updates:
                updates["email"] = normalize_email(updates["email"])
                if updates["email"] is not None:
                    collision = connection.scalar(
                        select(self.contacts.c.id).where(
                            self.contacts.c.workspace_id == self.workspace_id,
                            self.contacts.c.email == updates["email"],
                            self.contacts.c.id != contact_id,
                        )
                    )
                    if collision is not None:
                        raise DuplicateContactEmailError("Email already in use")
            updates["updated_at"] = datetime.now(UTC)
            try:
                row = connection.execute(
                    update(self.contacts)
                    .where(
                        self.contacts.c.workspace_id == self.workspace_id,
                        self.contacts.c.id == contact_id,
                    )
                    .values(**updates)
                    .returning(self.contacts)
                ).mappings().one()
            except IntegrityError as exc:
                raise DuplicateContactEmailError("Email already in use") from exc
            return Contact.model_validate(row)

    def list_deal_contacts(self, deal_id: UUID) -> list[DealContact]:
        with self.engine.connect() as connection:
            rows = connection.execute(
                select(
                    self.contacts,
                    self.deal_contacts.c.role.label("role"),
                    self.deal_contacts.c.created_at.label("linked_at"),
                )
                .join(
                    self.deal_contacts,
                    (self.contacts.c.id == self.deal_contacts.c.contact_id)
                    & (self.contacts.c.workspace_id == self.deal_contacts.c.workspace_id),
                )
                .where(
                    self.deal_contacts.c.workspace_id == self.workspace_id,
                    self.deal_contacts.c.deal_id == deal_id,
                )
                .order_by(self.deal_contacts.c.created_at.asc(), self.contacts.c.id.asc())
            )
            return [DealContact.model_validate(row) for row in rows.mappings()]

    def link_contact_to_deal(self, deal: Deal, payload: DealContactLink) -> DealContact | None:
        now = datetime.now(UTC)
        with self.engine.begin() as connection:
            if payload.contact_id is not None:
                contact_row = connection.execute(
                    select(self.contacts).where(
                        self.contacts.c.workspace_id == self.workspace_id,
                        self.contacts.c.id == payload.contact_id,
                    )
                ).mappings().one_or_none()
                if contact_row is None:
                    return None
            else:
                email = normalize_email(payload.email)
                company_name = payload.company_name if payload.company_name is not None else deal.company_name
                norm_name = normalize_text(payload.name) or payload.name.casefold()
                norm_company = normalize_text(company_name)
                contact_row = self._find_dedup_contact(
                    connection,
                    email=email,
                    normalized_name=norm_name,
                    normalized_company=norm_company,
                )
                if contact_row is None:
                    try:
                        with connection.begin_nested():
                            contact_row = connection.execute(
                                insert(self.contacts)
                                .values(
                                    id=uuid4(),
                                    workspace_id=self.workspace_id,
                                    name=payload.name,
                                    normalized_name=norm_name,
                                    email=email,
                                    company_name=company_name,
                                    normalized_company=norm_company,
                                    title=payload.title,
                                    phone=payload.phone,
                                    created_at=now,
                                    updated_at=now,
                                )
                                .returning(self.contacts)
                            ).mappings().one()
                    except IntegrityError:
                        contact_row = self._find_dedup_contact(
                            connection,
                            email=email,
                            normalized_name=norm_name,
                            normalized_company=norm_company,
                        )
                        if contact_row is None:
                            raise

            existing_link = connection.execute(
                select(self.deal_contacts).where(
                    self.deal_contacts.c.workspace_id == self.workspace_id,
                    self.deal_contacts.c.deal_id == deal.id,
                    self.deal_contacts.c.contact_id == contact_row["id"],
                )
            ).mappings().one_or_none()
            if existing_link is not None:
                if payload.role is not None and payload.role != existing_link["role"]:
                    existing_link = connection.execute(
                        update(self.deal_contacts)
                        .where(
                            self.deal_contacts.c.workspace_id == self.workspace_id,
                            self.deal_contacts.c.deal_id == deal.id,
                            self.deal_contacts.c.contact_id == contact_row["id"],
                        )
                        .values(role=payload.role)
                        .returning(self.deal_contacts)
                    ).mappings().one()
                return DealContact.model_validate({
                    **contact_row,
                    "role": existing_link["role"],
                    "linked_at": existing_link["created_at"],
                })

            link_row = connection.execute(
                insert(self.deal_contacts)
                .values(
                    workspace_id=self.workspace_id,
                    deal_id=deal.id,
                    contact_id=contact_row["id"],
                    role=payload.role,
                    created_at=now,
                )
                .returning(self.deal_contacts)
            ).mappings().one()
            return DealContact.model_validate({
                **contact_row,
                "role": link_row["role"],
                "linked_at": link_row["created_at"],
            })

    def unlink_contact_from_deal(self, deal_id: UUID, contact_id: UUID) -> bool:
        with self.engine.begin() as connection:
            result = connection.execute(
                delete(self.deal_contacts).where(
                    self.deal_contacts.c.workspace_id == self.workspace_id,
                    self.deal_contacts.c.deal_id == deal_id,
                    self.deal_contacts.c.contact_id == contact_id,
                )
            )
            return bool(result.rowcount)

    def get_memory_bank(self, deal_id: UUID) -> str | None:
        with self.engine.connect() as connection:
            return connection.scalar(select(self.memory_banks.c.bank_id).where(
                self.memory_banks.c.deal_id == deal_id,
                self.memory_banks.c.workspace_id == self.workspace_id,
            ))

    def ensure_memory_bank(self, deal_id: UUID) -> str:
        existing = self.get_memory_bank(deal_id)
        if existing is not None:
            return existing
        bank_id = f"dealmind-{uuid4().hex}"
        try:
            with self.engine.begin() as connection:
                connection.execute(insert(self.memory_banks).values(
                    workspace_id=self.workspace_id, deal_id=deal_id, bank_id=bank_id,
                ))
        except IntegrityError:
            # Another request may have already assigned a bank to this deal.
            existing = self.get_memory_bank(deal_id)
            if existing is None:
                raise
            return existing
        return bank_id


def current_workspace(request: Request, account: AccountDependency) -> UUID:
    request.state.account = account
    return account.workspace_id


def current_account_id(
    request: Request, workspace_id: Annotated[UUID, Depends(current_workspace)]
) -> UUID | None:
    account = getattr(request.state, "account", None)
    if account is not None and account.workspace_id == workspace_id:
        return account.id
    return None


def get_database(
    request: Request, workspace_id: Annotated[UUID, Depends(current_workspace)]
) -> WorkspaceDatabase:
    return WorkspaceDatabase(request.app.state.database, workspace_id)
