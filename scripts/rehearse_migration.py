"""Rehearse Alembic migrations safely against a database copy."""

from __future__ import annotations

import argparse
import ipaddress
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
from dataclasses import asdict
from pathlib import Path
from typing import Any
from urllib.parse import unquote


ROOT = Path(__file__).resolve().parent.parent
if __package__ in (None, "") and str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import inspect, text
from sqlalchemy.engine import make_url

from backend.app.backfill_signals import run_backfill
from backend.app.config import Settings
from backend.app.database import Database


TRACKED_TABLES = ("workspaces", "profiles", "deals", "interactions", "memory_banks")
NEW_TABLES = (
    "concerns", "objections", "briefs", "ai_usage", "deal_events",
    "contacts", "deal_contacts", "commitments",
)
SIGNAL_TABLES = ("concerns", "objections", "commitments")
VALID_ROLES = ("owner", "manager", "rep")
DEFAULT_MAX_BACKUP_AGE_HOURS = 24.0
AMBIGUOUS_QUERY_KEYS = frozenset(
    {"host", "hostaddr", "port", "dbname", "database", "service", "options"}
)
_SUPABASE_DIRECT_HOST_RE = re.compile(r"^db\.([a-z0-9-]+)\.supabase\.co$")
_SUPABASE_POOLER_HOST_RE = re.compile(r"(?:^|\.)pooler\.supabase\.com$")
_SCHEMA_IDENT_RE = re.compile(r"^[a-z_][a-z0-9_]*$")
_LOOPBACK_HOST = "__loopback__"


class RehearsalError(Exception):
    """Raised when the rehearsal refuses to run or cannot complete."""


def check_backup_gate(
    backup_marker: Path | None,
    backup_confirmed: bool,
    max_age_hours: float = DEFAULT_MAX_BACKUP_AGE_HOURS,
    *,
    now: float | None = None,
) -> dict[str, Any]:
    """Verify either a fresh backup marker file exists or explicit confirmation was given."""
    if max_age_hours <= 0:
        raise RehearsalError("--max-backup-age-hours must be greater than 0.")
    if backup_marker is not None:
        if not backup_marker.exists() or not backup_marker.is_file():
            raise RehearsalError(f"Backup marker file is missing: {backup_marker}")
        stat = backup_marker.stat()
        current_time = time.time() if now is None else now
        age_seconds = max(0.0, current_time - stat.st_mtime)
        max_age_seconds = max_age_hours * 3600.0
        if age_seconds > max_age_seconds:
            raise RehearsalError(
                f"Backup marker file is stale ({age_seconds / 3600.0:.2f}h old; "
                f"max allowed is {max_age_hours:g}h): {backup_marker}"
            )
        return {
            "status": "passed",
            "mode": "marker",
            "marker_path": str(backup_marker),
            "age_hours": round(age_seconds / 3600.0, 3),
            "max_age_hours": max_age_hours,
        }
    if backup_confirmed:
        return {
            "status": "passed",
            "mode": "confirmed",
        }
    raise RehearsalError(
        "Refusing to rehearse without backup verification. "
        "Pass --backup-marker <path> (fresh file) or --backup-confirmed."
    )


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--sqlite-path", type=Path, help="Path to source SQLite database.")
    target.add_argument("--source-url", help="Source PostgreSQL connection URL.")
    parser.add_argument(
        "--copy-path",
        type=Path,
        help="Optional destination path for the SQLite copy (defaults to a temporary file).",
    )
    parser.add_argument(
        "--copy-url",
        help="Destination PostgreSQL connection URL (must differ from source URL).",
    )
    parser.add_argument(
        "--schema",
        default="dealmind",
        help="Source PostgreSQL schema name (default: dealmind).",
    )
    parser.add_argument(
        "--copy-schema",
        help="Destination PostgreSQL schema name (defaults to --schema).",
    )
    parser.add_argument(
        "--pre-cloned",
        action="store_true",
        help="Skip pg_dump/pg_restore and run directly against the distinct --copy-url.",
    )
    parser.add_argument(
        "--backup-marker",
        type=Path,
        help="Path to a recent backup marker file.",
    )
    parser.add_argument(
        "--max-backup-age-hours",
        type=float,
        default=DEFAULT_MAX_BACKUP_AGE_HOURS,
        help=f"Maximum allowed age in hours for --backup-marker (default: {DEFAULT_MAX_BACKUP_AGE_HOURS:g}).",
    )
    parser.add_argument(
        "--backup-confirmed",
        action="store_true",
        help="Explicitly confirm that a fresh backup exists.",
    )
    parser.add_argument(
        "--keep-copy",
        action="store_true",
        help="Keep the temporary SQLite copy after the rehearsal finishes.",
    )
    parser.add_argument(
        "--format",
        dest="output_format",
        choices=("text", "json"),
        default="text",
        help="Report output format (default: text).",
    )
    return parser


def _emit(report: dict[str, Any], output_format: str) -> None:
    if output_format == "json":
        print(json.dumps(report, indent=2, sort_keys=True))
    else:
        print(format_text_report(report))


def _alembic_config(settings: Settings) -> Config:
    config = Config(str(ROOT / "backend" / "alembic.ini"))
    config.attributes["settings"] = settings
    return config


def _expected_head() -> str:
    config = Config(str(ROOT / "backend" / "alembic.ini"))
    script = ScriptDirectory.from_config(config)
    heads = script.get_heads()
    if len(heads) != 1:
        raise RehearsalError(f"Expected a single Alembic head, found: {heads}")
    return heads[0]


def _quote_ident(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _table_ref(table: str, schema: str | None) -> str:
    if schema:
        return f"{_quote_ident(schema)}.{_quote_ident(table)}"
    return _quote_ident(table)


def _snapshot_row_counts(engine, schema: str | None, tables: tuple[str, ...]) -> dict[str, int]:
    counts: dict[str, int] = {}
    with engine.connect() as connection:
        inspector = inspect(connection)
        for table in tables:
            if inspector.has_table(table, schema=schema):
                ref = _table_ref(table, schema)
                counts[table] = int(connection.execute(text(f"SELECT COUNT(*) FROM {ref}")).scalar_one())
    return counts


def clone_sqlite(source_path: Path, dest_path: Path) -> None:
    """Clone a SQLite database safely using the read-only source URI and backup API."""
    source_resolved = source_path.resolve()
    dest_resolved = dest_path.resolve()
    if not source_resolved.exists() or not source_resolved.is_file():
        raise RehearsalError(f"Source SQLite database does not exist: {source_path}")
    if source_resolved == dest_resolved or (
        dest_resolved.exists() and source_resolved.samefile(dest_resolved)
    ):
        raise RehearsalError("Copy SQLite path must be distinct from the source database path.")
    dest_resolved.parent.mkdir(parents=True, exist_ok=True)
    source_uri = f"{source_resolved.as_uri()}?mode=ro"
    source_conn = sqlite3.connect(source_uri, uri=True)
    dest_conn = sqlite3.connect(str(dest_resolved))
    try:
        source_conn.backup(dest_conn)
    finally:
        dest_conn.close()
        source_conn.close()


def _redact_url(raw_url: str) -> str:
    try:
        return make_url(raw_url).render_as_string(hide_password=True)
    except Exception:
        return "<invalid-url>"


def _normalize_host(raw_host: str) -> str:
    host = raw_host.strip().strip("[]").rstrip(".").lower()
    if not host:
        raise RehearsalError("PostgreSQL URL must include a host.")
    if host == "localhost":
        return _LOOPBACK_HOST
    try:
        addr = ipaddress.ip_address(host)
        if getattr(addr, "ipv4_mapped", None) is not None:
            addr = addr.ipv4_mapped
        if addr.is_loopback or addr.is_unspecified:
            return _LOOPBACK_HOST
    except ValueError:
        pass
    return host


def _extract_supabase_project_ref(raw_host: str, username: str | None) -> str | None:
    host = raw_host.strip().strip("[]").rstrip(".").lower()
    direct_match = _SUPABASE_DIRECT_HOST_RE.fullmatch(host)
    if direct_match:
        return direct_match.group(1)
    if _SUPABASE_POOLER_HOST_RE.search(host):
        decoded_user = unquote(username) if username else ""
        if not decoded_user or "." not in decoded_user:
            raise RehearsalError(
                "Ambiguous Supabase pooler URL: username must be '<role>.<project-ref>'."
            )
        role, ref = decoded_user.rsplit(".", 1)
        role = role.strip()
        ref = ref.strip().lower()
        if not role or not ref:
            raise RehearsalError(
                "Ambiguous Supabase pooler URL: username must be '<role>.<project-ref>'."
            )
        return ref
    return None


def _normalize_schema(schema: str | None) -> str:
    normalized = (schema if schema is not None else "dealmind").strip().lower()
    if not normalized or not _SCHEMA_IDENT_RE.fullmatch(normalized):
        raise RehearsalError(
            "PostgreSQL schema name is missing or ambiguous; provide a single valid identifier."
        )
    return normalized


def _parse_and_check_postgres_url(raw_url: str, schema: str) -> tuple[tuple[str, int, str, str], str | None]:
    try:
        url = make_url(raw_url)
    except Exception as exc:
        raise RehearsalError("Invalid PostgreSQL connection URL.") from exc
    if url.get_backend_name() not in {"postgres", "postgresql"}:
        raise RehearsalError("Connection URL must be a PostgreSQL URL.")
    bad_params = sorted({unquote(key).lower() for key in url.query} & AMBIGUOUS_QUERY_KEYS)
    if bad_params:
        raise RehearsalError(
            "Refusing ambiguous PostgreSQL URL with connection-override query parameter(s): "
            + ", ".join(bad_params)
            + "."
        )
    raw_host = (url.host or "").strip()
    if not raw_host:
        raise RehearsalError("PostgreSQL URL must include a host.")
    host = _normalize_host(raw_host)
    project_ref = _extract_supabase_project_ref(raw_host, url.username)
    port = int(url.port or 5432)
    database = (url.database or "").strip("/")
    if not database:
        raise RehearsalError("PostgreSQL URL must include a database name.")
    normalized_schema = _normalize_schema(schema)
    return (host, port, database, normalized_schema), project_ref


def postgres_target_identity(raw_url: str, schema: str) -> tuple[str, int, str, str]:
    """Return normalized (host, port, database, schema) for a PostgreSQL URL."""
    identity, _ = _parse_and_check_postgres_url(raw_url, schema)
    return identity


def validate_postgres_copy_url(
    source_url: str,
    copy_url: str | None,
    source_schema: str,
    copy_schema: str,
) -> tuple[str, str]:
    """Validate that copy_url is present, PostgreSQL, unambiguous, and distinct from source."""
    if not copy_url:
        raise RehearsalError(
            "PostgreSQL rehearsal requires an explicit --copy-url distinct from --source-url."
        )
    source_id, source_ref = _parse_and_check_postgres_url(source_url, source_schema)
    copy_id, copy_ref = _parse_and_check_postgres_url(copy_url, copy_schema)
    if source_ref and copy_ref and source_ref == copy_ref:
        raise RehearsalError(
            "Refusing PostgreSQL rehearsal: --copy-url resolves to the same Supabase project "
            f"ref as --source-url ({copy_ref}). Provide a distinct copy/staging project."
        )
    if source_id == copy_id:
        raise RehearsalError(
            "Refusing PostgreSQL rehearsal: --copy-url matches --source-url "
            f"(host={copy_id[0]}, port={copy_id[1]}, db={copy_id[2]}, schema={copy_id[3]}). "
            "Provide a distinct copy/staging target."
        )
    return _redact_url(source_url), _redact_url(copy_url)


def clone_postgres_with_pg_dump(
    source_url: str,
    copy_url: str,
    source_schema: str,
    copy_schema: str,
) -> bool:
    """Clone PostgreSQL schema via pg_dump/pg_restore when both tools are installed."""
    pg_dump = shutil.which("pg_dump")
    pg_restore = shutil.which("pg_restore")
    if not pg_dump or not pg_restore:
        return False
    if source_schema != copy_schema:
        raise RehearsalError(
            "Automatic pg_dump/pg_restore requires --schema and --copy-schema to match "
            "on distinct databases. Pass --pre-cloned for a schema-renamed copy."
        )
    fd, raw_dump = tempfile.mkstemp(prefix="dealmind-rehearsal-", suffix=".dump")
    os.close(fd)
    dump_path = Path(raw_dump)
    sanitized_env = {
        key: value
        for key, value in os.environ.items()
        if key.upper() not in {
            "PGHOST", "PGHOSTADDR", "PGPORT", "PGDATABASE",
            "PGSERVICE", "PGSERVICEFILE", "PGOPTIONS",
        }
    }
    try:
        dump_res = subprocess.run(
            [
                pg_dump,
                "--format=custom",
                "--no-owner",
                "--no-privileges",
                "--schema", source_schema,
                "--file", str(dump_path),
                "--dbname", source_url,
            ],
            env=sanitized_env,
            capture_output=True,
            text=True,
            check=False,
        )
        if dump_res.returncode != 0:
            raise RehearsalError(f"pg_dump failed with exit code {dump_res.returncode}.")
        restore_res = subprocess.run(
            [
                pg_restore,
                "--clean",
                "--if-exists",
                "--no-owner",
                "--no-privileges",
                "--dbname", copy_url,
                str(dump_path),
            ],
            env=sanitized_env,
            capture_output=True,
            text=True,
            check=False,
        )
        if restore_res.returncode != 0:
            raise RehearsalError(f"pg_restore failed with exit code {restore_res.returncode}.")
        return True
    finally:
        dump_path.unlink(missing_ok=True)


def check_postgres_rls_and_grants(connection, schema: str) -> dict[str, Any]:
    """Verify RLS enabled, policy present, and PUBLIC/anon/authenticated grants revoked."""
    problems: list[str] = []
    for table in NEW_TABLES:
        rls_row = connection.execute(
            text(
                "SELECT c.relrowsecurity "
                "FROM pg_class c "
                "JOIN pg_namespace n ON n.oid = c.relnamespace "
                "WHERE n.nspname = :schema AND c.relname = :table"
            ),
            {"schema": schema, "table": table},
        ).fetchone()
        if rls_row is None:
            problems.append(f"{table}: table missing in pg_class")
            continue
        if not bool(rls_row[0]):
            problems.append(f"{table}: RLS is disabled")

        policy_count = int(
            connection.execute(
                text(
                    "SELECT COUNT(*) FROM pg_policies "
                    "WHERE schemaname = :schema AND tablename = :table"
                ),
                {"schema": schema, "table": table},
            ).scalar_one()
        )
        if policy_count < 1:
            problems.append(f"{table}: no RLS policy found")

        direct_grants = connection.execute(
            text(
                "SELECT CASE WHEN acl.grantee = 0 THEN 'PUBLIC' ELSE r.rolname END AS grantee, "
                "acl.privilege_type "
                "FROM pg_class c "
                "JOIN pg_namespace n ON n.oid = c.relnamespace "
                "CROSS JOIN LATERAL aclexplode(c.relacl) AS acl "
                "LEFT JOIN pg_roles r ON r.oid = acl.grantee "
                "WHERE n.nspname = :schema AND c.relname = :table "
                "AND (acl.grantee = 0 OR r.rolname IN ('anon', 'authenticated'))"
            ),
            {"schema": schema, "table": table},
        ).fetchall()
        if direct_grants:
            formatted = ", ".join(f"{row[0]}:{row[1]}" for row in direct_grants)
            problems.append(f"{table}: direct grants remain ({formatted})")

    if not problems:
        return {
            "name": "rls_and_grants",
            "status": "passed",
            "detail": (
                f"RLS enabled with policy and direct grants revoked on: {', '.join(NEW_TABLES)}."
            ),
        }
    return {
        "name": "rls_and_grants",
        "status": "failed",
        "detail": "; ".join(problems),
    }


def _check_postgres_constraints(connection, schema: str) -> dict[str, Any]:
    unvalidated = connection.execute(
        text(
            "SELECT con.conname, rel.relname "
            "FROM pg_constraint con "
            "JOIN pg_class rel ON rel.oid = con.conrelid "
            "JOIN pg_namespace n ON n.oid = rel.relnamespace "
            "WHERE n.nspname = :schema AND NOT con.convalidated"
        ),
        {"schema": schema},
    ).fetchall()
    if not unvalidated:
        return {
            "name": "foreign_keys",
            "status": "passed",
            "detail": "All PostgreSQL schema constraints are validated.",
        }
    details = ", ".join(f"{row[1]}.{row[0]}" for row in unvalidated[:5])
    return {
        "name": "foreign_keys",
        "status": "failed",
        "detail": f"Unvalidated constraint(s): {details}",
    }


def _remove_sqlite_file(path: Path) -> None:
    for candidate in (path, Path(f"{path}-wal"), Path(f"{path}-shm"), Path(f"{path}-journal")):
        candidate.unlink(missing_ok=True)


def verify_database(
    engine,
    schema: str | None,
    before_counts: dict[str, int],
    expected_head: str,
) -> tuple[list[dict[str, Any]], dict[str, int], dict[str, int], str | None]:
    """Verify Alembic head, row counts, role normalization, new tables, and constraints."""
    checks: list[dict[str, Any]] = []
    after_counts: dict[str, int] = {}
    new_table_counts: dict[str, int] = {}
    actual_head: str | None = None
    is_sqlite = engine.dialect.name == "sqlite"

    with engine.connect() as connection:
        inspector = inspect(connection)

        # 1. Alembic head
        if inspector.has_table("alembic_version", schema=schema):
            ver_ref = _table_ref("alembic_version", schema)
            versions = [
                row[0]
                for row in connection.execute(text(f"SELECT version_num FROM {ver_ref}")).fetchall()
            ]
            actual_head = versions[0] if len(versions) == 1 else ",".join(versions) or None
            if versions == [expected_head]:
                checks.append({
                    "name": "alembic_head",
                    "status": "passed",
                    "detail": f"At head revision {expected_head}.",
                })
            else:
                checks.append({
                    "name": "alembic_head",
                    "status": "failed",
                    "detail": f"Expected revision {expected_head}, found {versions!r}.",
                })
        else:
            checks.append({
                "name": "alembic_head",
                "status": "failed",
                "detail": "Missing alembic_version table.",
            })

        # 2. Row counts preserved
        mismatches = []
        for table in TRACKED_TABLES:
            if inspector.has_table(table, schema=schema):
                ref = _table_ref(table, schema)
                after_counts[table] = int(
                    connection.execute(text(f"SELECT COUNT(*) FROM {ref}")).scalar_one()
                )
        for table, before_count in before_counts.items():
            after_count = after_counts.get(table)
            if after_count != before_count:
                mismatches.append(f"{table}: before={before_count}, after={after_count}")
        if not mismatches:
            checks.append({
                "name": "row_counts_preserved",
                "status": "passed",
                "detail": f"Preserved row counts for {len(before_counts)} table(s).",
            })
        else:
            checks.append({
                "name": "row_counts_preserved",
                "status": "failed",
                "detail": "Row count mismatch: " + "; ".join(mismatches),
            })

        # 3. Role normalization
        if inspector.has_table("profiles", schema=schema):
            profiles_ref = _table_ref("profiles", schema)
            member_count = int(
                connection.execute(
                    text(f"SELECT COUNT(*) FROM {profiles_ref} WHERE role = 'member'")
                ).scalar_one()
            )
            placeholders = ", ".join(f"'{role}'" for role in VALID_ROLES)
            invalid_count = int(
                connection.execute(
                    text(f"SELECT COUNT(*) FROM {profiles_ref} WHERE role NOT IN ({placeholders})")
                ).scalar_one()
            )
            if member_count == 0 and invalid_count == 0:
                checks.append({
                    "name": "roles_normalized",
                    "status": "passed",
                    "detail": "Zero 'member' rows and all roles in owner|manager|rep.",
                })
            else:
                checks.append({
                    "name": "roles_normalized",
                    "status": "failed",
                    "detail": (
                        f"Found {member_count} 'member' row(s) and "
                        f"{invalid_count} invalid role row(s)."
                    ),
                })
        else:
            checks.append({
                "name": "roles_normalized",
                "status": "failed",
                "detail": "Missing profiles table.",
            })

        # 4. New tables exist
        missing_tables = []
        for table in NEW_TABLES:
            if inspector.has_table(table, schema=schema):
                ref = _table_ref(table, schema)
                new_table_counts[table] = int(
                    connection.execute(text(f"SELECT COUNT(*) FROM {ref}")).scalar_one()
                )
            else:
                missing_tables.append(table)
        if not missing_tables:
            checks.append({
                "name": "new_tables_exist",
                "status": "passed",
                "detail": f"All new tables exist: {', '.join(NEW_TABLES)}.",
            })
        else:
            checks.append({
                "name": "new_tables_exist",
                "status": "failed",
                "detail": f"Missing new table(s): {', '.join(missing_tables)}.",
            })

        # 5. Foreign key / constraint integrity
        if is_sqlite:
            violations = connection.exec_driver_sql("PRAGMA foreign_key_check").fetchall()
            if not violations:
                checks.append({
                    "name": "foreign_keys",
                    "status": "passed",
                    "detail": "PRAGMA foreign_key_check returned zero violations.",
                })
            else:
                checks.append({
                    "name": "foreign_keys",
                    "status": "failed",
                    "detail": f"PRAGMA foreign_key_check found {len(violations)} violation(s): {violations[:5]}",
                })
            checks.append({
                "name": "rls_and_grants",
                "status": "skipped",
                "detail": "RLS and grant checks apply to PostgreSQL only.",
            })
        else:
            checks.append(_check_postgres_constraints(connection, schema or "dealmind"))
            checks.append(check_postgres_rls_and_grants(connection, schema or "dealmind"))

    return checks, after_counts, new_table_counts, actual_head


def _run_and_verify_backfill(
    database: Database,
    schema: str | None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Run backfill_signals twice against the migrated copy and assert idempotency."""
    try:
        run1 = run_backfill(database)
    except Exception as exc:
        raise RehearsalError(f"Signal backfill failed: {exc}") from exc
    counts_after_run1 = _snapshot_row_counts(database.engine, schema, SIGNAL_TABLES)

    try:
        run2 = run_backfill(database)
    except Exception as exc:
        raise RehearsalError(f"Signal backfill verification (second run) failed: {exc}") from exc
    counts_after_run2 = _snapshot_row_counts(database.engine, schema, SIGNAL_TABLES)

    run1_dict = asdict(run1)
    run2_dict = asdict(run2)
    backfill_report = {
        "run1": run1_dict,
        "run2": run2_dict,
        "counts_after_run1": counts_after_run1,
        "counts_after_run2": counts_after_run2,
    }
    idempotent = (
        run2.concerns_created == 0
        and run2.objections_created == 0
        and run2.signals_resolved == 0
        and run2.signals_reopened == 0
        and counts_after_run1 == counts_after_run2
    )
    if idempotent:
        check = {
            "name": "backfill_signals",
            "status": "passed",
            "detail": (
                f"Backfill idempotent across 2 runs "
                f"(run1 created {run1.concerns_created} concerns / {run1.objections_created} objections; "
                f"run2 created 0 / 0, resolved 0; counts={counts_after_run2})."
            ),
        }
    else:
        check = {
            "name": "backfill_signals",
            "status": "failed",
            "detail": (
                "Backfill was not idempotent on second run: "
                f"run2={run2_dict}, counts_after_run1={counts_after_run1}, "
                f"counts_after_run2={counts_after_run2}."
            ),
        }
    return check, backfill_report


def rehearse_sqlite(
    source_path: Path,
    *,
    backup_gate: dict[str, Any],
    copy_path: Path | None = None,
    keep_copy: bool = False,
) -> dict[str, Any]:
    created_temp = False
    if copy_path is None:
        fd, raw_temp = tempfile.mkstemp(prefix="dealmind-rehearsal-", suffix=".sqlite3")
        os.close(fd)
        dest_path = Path(raw_temp)
        dest_path.unlink(missing_ok=True)
        created_temp = True
    else:
        dest_path = copy_path

    try:
        clone_sqlite(source_path, dest_path)
        copy_settings = Settings(_env_file=None, supabase_db_url=None, sqlite_path=dest_path.resolve())
        expected_head = _expected_head()

        before_db = Database(copy_settings)
        try:
            before_counts = _snapshot_row_counts(before_db.engine, None, TRACKED_TABLES)
        finally:
            before_db.engine.dispose()

        command.upgrade(_alembic_config(copy_settings), "head")

        backfill_report: dict[str, Any] | None = None
        after_db = Database(copy_settings)
        try:
            checks, after_counts, new_table_counts, actual_head = verify_database(
                after_db.engine, None, before_counts, expected_head,
            )
            new_tables_ok = any(
                c["name"] == "new_tables_exist" and c["status"] == "passed" for c in checks
            )
            if new_tables_ok:
                backfill_check, backfill_report = _run_and_verify_backfill(after_db, None)
                checks.append(backfill_check)
                new_table_counts = _snapshot_row_counts(after_db.engine, None, NEW_TABLES)
            else:
                checks.append({
                    "name": "backfill_signals",
                    "status": "skipped",
                    "detail": "Skipped backfill because required new tables are missing.",
                })
        finally:
            after_db.engine.dispose()

        ok = all(check["status"] != "failed" for check in checks)
        report: dict[str, Any] = {
            "ok": ok,
            "dialect": "sqlite",
            "source": str(source_path),
            "copy": str(dest_path),
            "clone_method": "sqlite_backup",
            "backup_gate": backup_gate,
            "alembic_head": {"expected": expected_head, "actual": actual_head},
            "row_counts": {
                "before": before_counts,
                "after": after_counts,
                "new_tables": new_table_counts,
            },
            "checks": checks,
        }
        if backfill_report is not None:
            report["backfill"] = backfill_report
        return report
    finally:
        if created_temp and not keep_copy:
            _remove_sqlite_file(dest_path)


def rehearse_postgres(
    source_url: str,
    copy_url: str | None,
    *,
    backup_gate: dict[str, Any],
    source_schema: str = "dealmind",
    copy_schema: str | None = None,
    pre_cloned: bool = False,
) -> dict[str, Any]:
    effective_copy_schema = source_schema if copy_schema is None else copy_schema
    redacted_source, redacted_copy = validate_postgres_copy_url(
        source_url, copy_url, source_schema, effective_copy_schema,
    )
    assert copy_url is not None

    clone_method = "pre_cloned"
    if not pre_cloned:
        if clone_postgres_with_pg_dump(
            source_url, copy_url, source_schema, effective_copy_schema
        ):
            clone_method = "pg_dump_restore"

    copy_settings = Settings(
        _env_file=None,
        supabase_db_url=copy_url,
        supabase_db_schema=effective_copy_schema,
    )
    expected_head = _expected_head()

    before_db = Database(copy_settings)
    try:
        before_counts = _snapshot_row_counts(
            before_db.engine, effective_copy_schema, TRACKED_TABLES
        )
    finally:
        before_db.engine.dispose()

    command.upgrade(_alembic_config(copy_settings), "head")

    backfill_report: dict[str, Any] | None = None
    after_db = Database(copy_settings)
    try:
        checks, after_counts, new_table_counts, actual_head = verify_database(
            after_db.engine, effective_copy_schema, before_counts, expected_head,
        )
        new_tables_ok = any(
            c["name"] == "new_tables_exist" and c["status"] == "passed" for c in checks
        )
        if not new_tables_ok and "new_tables_exist" in {c["name"] for c in checks}:
            checks.append({
                "name": "backfill_signals",
                "status": "skipped",
                "detail": "Skipped backfill because required new tables are missing.",
            })
        else:
            backfill_check, backfill_report = _run_and_verify_backfill(
                after_db, effective_copy_schema
            )
            checks.append(backfill_check)
            new_table_counts = _snapshot_row_counts(
                after_db.engine, effective_copy_schema, NEW_TABLES
            )
    finally:
        after_db.engine.dispose()

    ok = all(check["status"] != "failed" for check in checks)
    report: dict[str, Any] = {
        "ok": ok,
        "dialect": "postgresql",
        "source": redacted_source,
        "copy": redacted_copy,
        "schema": effective_copy_schema,
        "clone_method": clone_method,
        "backup_gate": backup_gate,
        "alembic_head": {"expected": expected_head, "actual": actual_head},
        "row_counts": {
            "before": before_counts,
            "after": after_counts,
            "new_tables": new_table_counts,
        },
        "checks": checks,
    }
    if backfill_report is not None:
        report["backfill"] = backfill_report
    return report


def format_text_report(report: dict[str, Any]) -> str:
    status = "PASSED" if report.get("ok") else "FAILED"
    lines = [f"Migration rehearsal: {status}"]
    if report.get("dialect"):
        lines.append(f"Dialect: {report['dialect']} ({report.get('clone_method', 'unknown')})")
    if report.get("source"):
        lines.append(f"Source: {report['source']}")
    if report.get("copy"):
        lines.append(f"Copy: {report['copy']}")
    if report.get("alembic_head"):
        head = report["alembic_head"]
        lines.append(f"Alembic head: actual={head.get('actual')} expected={head.get('expected')}")
    for check in report.get("checks", ()):
        lines.append(f"  [{check['status'].upper()}] {check['name']}: {check['detail']}")
    if report.get("error"):
        lines.append(f"Error: {report['error']}")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        backup_gate = check_backup_gate(
            args.backup_marker,
            args.backup_confirmed,
            args.max_backup_age_hours,
        )
        if args.sqlite_path is not None:
            report = rehearse_sqlite(
                args.sqlite_path,
                backup_gate=backup_gate,
                copy_path=args.copy_path,
                keep_copy=args.keep_copy,
            )
        else:
            report = rehearse_postgres(
                args.source_url,
                args.copy_url,
                backup_gate=backup_gate,
                source_schema=args.schema,
                copy_schema=args.copy_schema,
                pre_cloned=args.pre_cloned,
            )
    except RehearsalError as exc:
        _emit({"ok": False, "error": str(exc)}, args.output_format)
        return 2
    except Exception as exc:
        _emit({"ok": False, "error": f"Rehearsal failed: {exc}"}, args.output_format)
        return 1
    _emit(report, args.output_format)
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
