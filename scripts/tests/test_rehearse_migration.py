import json
import os
import sqlite3
import time
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config

from backend.app.config import Settings
from backend.app.database import Database
from backend.app.schema_v2 import workspace_schema
from scripts.rehearse_migration import (
    RehearsalError,
    _expected_head,
    check_postgres_rls_and_grants,
    main,
    rehearse_postgres,
    validate_postgres_copy_url,
    verify_database,
)


ROOT = Path(__file__).resolve().parents[2]


def _migrate_sqlite(path: Path, revision: str) -> None:
    settings = Settings(_env_file=None, supabase_db_url=None, sqlite_path=path)
    config = Config(str(ROOT / "backend" / "alembic.ini"))
    config.attributes["settings"] = settings
    command.upgrade(config, revision)


def _seed_v2_sqlite(path: Path, *, role: str = "member") -> tuple[str, str]:
    _migrate_sqlite(path, "0002_workspaces")
    settings = Settings(_env_file=None, supabase_db_url=None, sqlite_path=path)
    database = Database(settings)
    workspace_id = uuid4()
    profile_id = uuid4()
    deal_id = uuid4()
    interaction_id = uuid4()
    now = datetime.now(UTC)
    try:
        with database.engine.begin() as connection:
            v2 = workspace_schema(None)
            connection.execute(v2.tables["workspaces"].insert().values(
                id=workspace_id, name="Rehearsal Workspace", created_at=now,
            ))
            connection.execute(v2.tables["profiles"].insert().values(
                id=profile_id,
                workspace_id=workspace_id,
                email="rep@example.invalid",
                full_name="Rep User",
                role=role,
                active=True,
                created_at=now,
            ))
            connection.execute(v2.tables["deals"].insert().values(
                id=deal_id,
                workspace_id=workspace_id,
                company_name="Acme Corp",
                deal_value=42000,
                stage="Discovery",
                status="On Track",
                owner_id=profile_id,
                created_at=now,
                updated_at=now,
            ))
            connection.execute(v2.tables["interactions"].insert().values(
                id=interaction_id,
                workspace_id=workspace_id,
                deal_id=deal_id,
                interaction_type="call",
                title="Kickoff",
                content="Security review is a concern.",
                timestamp=now,
                created_at=now,
                memory_sync_status="not_configured",
            ))
            connection.execute(v2.tables["memory_banks"].insert().values(
                deal_id=deal_id,
                workspace_id=workspace_id,
                bank_id="bank-rehearsal-1",
            ))
    finally:
        database.engine.dispose()
    return str(profile_id), str(deal_id)


def test_refuses_without_backup_marker_or_confirmation(tmp_path, capsys):
    db_path = tmp_path / "source.sqlite3"
    _seed_v2_sqlite(db_path)

    exit_code = main([
        "--sqlite-path", str(db_path),
        "--format", "json",
    ])
    assert exit_code != 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["ok"] is False
    assert "backup" in payload["error"].lower()


def test_refuses_stale_backup_marker(tmp_path, capsys):
    db_path = tmp_path / "source.sqlite3"
    _seed_v2_sqlite(db_path)
    marker = tmp_path / "backup.ok"
    marker.write_text("backed up\n", encoding="utf-8")
    stale_time = time.time() - (25 * 3600)
    os.utime(marker, (stale_time, stale_time))

    exit_code = main([
        "--sqlite-path", str(db_path),
        "--backup-marker", str(marker),
        "--max-backup-age-hours", "24",
        "--format", "json",
    ])
    assert exit_code != 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["ok"] is False
    assert "stale" in payload["error"].lower()


def test_refuses_missing_backup_marker_file(tmp_path, capsys):
    db_path = tmp_path / "source.sqlite3"
    _seed_v2_sqlite(db_path)
    missing = tmp_path / "does-not-exist.marker"

    exit_code = main([
        "--sqlite-path", str(db_path),
        "--backup-marker", str(missing),
        "--format", "json",
    ])
    assert exit_code != 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["ok"] is False
    assert "missing" in payload["error"].lower() or "exist" in payload["error"].lower()


def _sqlite_state(path: Path) -> tuple[str, list[str], set[str], list[tuple]]:
    conn = sqlite3.connect(str(path))
    try:
        version = conn.execute("SELECT version_num FROM alembic_version").fetchone()[0]
        roles = [row[0] for row in conn.execute("SELECT role FROM profiles").fetchall()]
        tables = {
            row[0]
            for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall()
        }
        fk_violations = conn.execute("PRAGMA foreign_key_check").fetchall()
        return version, roles, tables, fk_violations
    finally:
        conn.close()


def test_sqlite_rehearsal_clones_and_upgrades_copy_leaving_source_untouched(tmp_path, capsys):
    source = tmp_path / "source.sqlite3"
    copy = tmp_path / "copy.sqlite3"
    marker = tmp_path / "backup.ok"
    _seed_v2_sqlite(source, role="member")
    marker.write_text("ok\n", encoding="utf-8")

    exit_code = main([
        "--sqlite-path", str(source),
        "--copy-path", str(copy),
        "--backup-marker", str(marker),
        "--format", "json",
    ])
    assert exit_code == 0
    report = json.loads(capsys.readouterr().out)
    assert report["ok"] is True
    assert report["dialect"] == "sqlite"
    assert report["clone_method"] == "sqlite_backup"
    assert report["backup_gate"]["mode"] == "marker"
    assert report["row_counts"]["before"] == report["row_counts"]["after"]
    assert report["row_counts"]["after"] == {
        "workspaces": 1,
        "profiles": 1,
        "deals": 1,
        "interactions": 1,
        "memory_banks": 1,
    }
    checks = {c["name"]: c["status"] for c in report["checks"]}
    assert checks["alembic_head"] == "passed"
    assert checks["row_counts_preserved"] == "passed"
    assert checks["roles_normalized"] == "passed"
    assert checks["new_tables_exist"] == "passed"
    assert checks["foreign_keys"] == "passed"
    assert checks["rls_and_grants"] == "skipped"

    src_version, src_roles, src_tables, _ = _sqlite_state(source)
    assert src_version == "0002_workspaces"
    assert src_roles == ["member"]
    assert not (
        {"concerns", "objections", "briefs", "ai_usage", "deal_events", "contacts", "deal_contacts"}
        & src_tables
    )

    copy_version, copy_roles, copy_tables, copy_fks = _sqlite_state(copy)
    assert copy_version == report["alembic_head"]["expected"]
    assert copy_roles == ["rep"]
    assert {
        "concerns", "objections", "briefs", "ai_usage", "deal_events", "contacts", "deal_contacts"
    } <= copy_tables
    assert copy_fks == []


def test_sqlite_temp_copy_cleaned_up_by_default_and_kept_with_flag(tmp_path, capsys):
    source = tmp_path / "source.sqlite3"
    _seed_v2_sqlite(source, role="member")

    exit_code = main([
        "--sqlite-path", str(source),
        "--backup-confirmed",
        "--format", "json",
    ])
    assert exit_code == 0
    cleaned_report = json.loads(capsys.readouterr().out)
    assert not Path(cleaned_report["copy"]).exists()

    exit_code = main([
        "--sqlite-path", str(source),
        "--backup-confirmed",
        "--keep-copy",
        "--format", "json",
    ])
    assert exit_code == 0
    kept_report = json.loads(capsys.readouterr().out)
    kept_path = Path(kept_report["copy"])
    try:
        assert kept_path.exists()
        copy_version, copy_roles, _, _ = _sqlite_state(kept_path)
        assert copy_version == kept_report["alembic_head"]["expected"]
        assert copy_roles == ["rep"]
    finally:
        kept_path.unlink(missing_ok=True)


def test_sqlite_refuses_copy_path_equal_to_source(tmp_path, capsys):
    source = tmp_path / "source.sqlite3"
    _seed_v2_sqlite(source, role="member")

    exit_code = main([
        "--sqlite-path", str(source),
        "--copy-path", str(source),
        "--backup-confirmed",
        "--format", "json",
    ])
    assert exit_code != 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["ok"] is False
    src_version, src_roles, _, _ = _sqlite_state(source)
    assert src_version == "0002_workspaces"
    assert src_roles == ["member"]


@pytest.mark.parametrize(
    ("source_url", "copy_url", "source_schema", "copy_schema"),
    [
        (
            "postgresql://user:secret@db.example.invalid:5432/prod",
            "postgresql://user:secret@db.example.invalid:5432/prod",
            "dealmind",
            "dealmind",
        ),
        (
            "postgresql://user:secret@db.example.invalid/prod",
            "postgres://other:otherpw@DB.EXAMPLE.INVALID:5432/prod",
            "dealmind",
            "dealmind",
        ),
        (
            "postgresql://user:secret@db.example.invalid/prod",
            "postgresql://user:secret@db.example.invalid/prod",
            "dealmind",
            None,
        ),
    ],
)
def test_postgres_refuses_matching_copy_target_and_redacts_secrets(
    source_url, copy_url, source_schema, copy_schema, capsys,
):
    argv = [
        "--source-url", source_url,
        "--copy-url", copy_url,
        "--schema", source_schema,
        "--backup-confirmed",
        "--format", "json",
    ]
    if copy_schema is not None:
        argv.extend(["--copy-schema", copy_schema])

    exit_code = main(argv)
    assert exit_code != 0
    raw = capsys.readouterr().out
    assert "secret" not in raw
    assert "otherpw" not in raw
    payload = json.loads(raw)
    assert payload["ok"] is False
    assert "distinct" in payload["error"].lower() or "match" in payload["error"].lower()


def test_postgres_requires_copy_url(capsys):
    exit_code = main([
        "--source-url", "postgresql://user:secret@db.example.invalid/prod",
        "--backup-confirmed",
        "--format", "json",
    ])
    assert exit_code != 0
    raw = capsys.readouterr().out
    assert "secret" not in raw
    payload = json.loads(raw)
    assert payload["ok"] is False
    assert "copy-url" in payload["error"].lower()


def test_validate_postgres_copy_url_accepts_distinct_database_or_schema():
    src_redacted, copy_redacted = validate_postgres_copy_url(
        "postgresql://user:secret@db.example.invalid:5432/prod",
        "postgresql://user:other@db.example.invalid:5432/prod_copy",
        "dealmind",
        "dealmind",
    )
    assert "secret" not in src_redacted
    assert "other" not in copy_redacted
    assert "prod_copy" in copy_redacted

    validate_postgres_copy_url(
        "postgresql://user:secret@db.example.invalid:5432/prod",
        "postgresql://user:secret@db.example.invalid:5432/prod",
        "dealmind",
        "dealmind_rehearsal",
    )


def test_fails_nonzero_when_head_db_missing_tables_and_has_member_role(tmp_path, capsys):
    source = tmp_path / "tampered.sqlite3"
    _seed_v2_sqlite(source, role="member")
    head = _expected_head()
    conn = sqlite3.connect(str(source))
    try:
        conn.execute("UPDATE alembic_version SET version_num = ?", (head,))
        conn.commit()
    finally:
        conn.close()

    exit_code = main([
        "--sqlite-path", str(source),
        "--backup-confirmed",
        "--format", "json",
    ])
    assert exit_code != 0
    report = json.loads(capsys.readouterr().out)
    assert report["ok"] is False
    checks = {c["name"]: c["status"] for c in report["checks"]}
    assert checks["roles_normalized"] == "failed"
    assert checks["new_tables_exist"] == "failed"
    src_version, src_roles, _, _ = _sqlite_state(source)
    assert src_version == head
    assert src_roles == ["member"]


def test_fails_nonzero_when_foreign_key_violation_exists(tmp_path, capsys):
    source = tmp_path / "corrupt_fk.sqlite3"
    _seed_v2_sqlite(source, role="rep")
    conn = sqlite3.connect(str(source))
    try:
        conn.execute("PRAGMA foreign_keys = OFF")
        conn.execute(
            "UPDATE deals SET owner_id = ?",
            (uuid4().hex,),
        )
        conn.commit()
    finally:
        conn.close()

    exit_code = main([
        "--sqlite-path", str(source),
        "--backup-confirmed",
        "--format", "json",
    ])
    assert exit_code != 0
    report = json.loads(capsys.readouterr().out)
    assert report["ok"] is False
    assert "foreign key" in report["error"].lower()


def test_verify_database_detects_row_count_mismatch(tmp_path):
    db_path = tmp_path / "head.sqlite3"
    _seed_v2_sqlite(db_path, role="member")
    _migrate_sqlite(db_path, "head")
    settings = Settings(_env_file=None, supabase_db_url=None, sqlite_path=db_path)
    database = Database(settings)
    try:
        checks, _, _, _ = verify_database(
            database.engine,
            None,
            {"workspaces": 1, "profiles": 1, "deals": 5, "interactions": 1, "memory_banks": 1},
            _expected_head(),
        )
    finally:
        database.engine.dispose()

    row_check = next(c for c in checks if c["name"] == "row_counts_preserved")
    assert row_check["status"] == "failed"
    assert "deals: before=5, after=1" in row_check["detail"]


def test_text_report_output_on_success(tmp_path, capsys):
    source = tmp_path / "source.sqlite3"
    _seed_v2_sqlite(source, role="member")

    exit_code = main([
        "--sqlite-path", str(source),
        "--backup-confirmed",
    ])
    assert exit_code == 0
    output = capsys.readouterr().out
    assert "Migration rehearsal: PASSED" in output
    for check_name in (
        "alembic_head",
        "row_counts_preserved",
        "roles_normalized",
        "new_tables_exist",
        "foreign_keys",
        "rls_and_grants",
    ):
        assert check_name in output


class _FakeResult:
    def __init__(self, rows):
        self._rows = rows

    def fetchone(self):
        return self._rows[0] if self._rows else None

    def fetchall(self):
        return list(self._rows)

    def scalar_one(self):
        return self._rows[0][0]


class _FakePgConnection:
    def __init__(self, rls_map, policy_map, grants_map):
        self._rls_map = rls_map
        self._policy_map = policy_map
        self._grants_map = grants_map

    def execute(self, statement, params):
        sql = str(statement)
        table = params["table"]
        if "relrowsecurity" in sql:
            return _FakeResult([(self._rls_map[table],)])
        if "pg_policies" in sql:
            return _FakeResult([(self._policy_map[table],)])
        if "aclexplode" in sql:
            return _FakeResult(self._grants_map[table])
        raise AssertionError(f"Unexpected SQL: {sql}")


def test_check_postgres_rls_and_grants_passes_and_catches_gaps():
    tables = ("concerns", "objections", "briefs", "ai_usage", "deal_events", "contacts", "deal_contacts", "commitments")
    healthy = _FakePgConnection(
        rls_map={t: True for t in tables},
        policy_map={t: 1 for t in tables},
        grants_map={t: [] for t in tables},
    )
    ok_check = check_postgres_rls_and_grants(healthy, "dealmind")
    assert ok_check["status"] == "passed"
    assert "contacts" in ok_check["detail"]
    assert "deal_contacts" in ok_check["detail"]
    assert "commitments" in ok_check["detail"]

    broken = _FakePgConnection(
        rls_map={
            "concerns": True,
            "objections": True,
            "briefs": False,
            "ai_usage": True,
            "deal_events": True,
            "contacts": False,
            "deal_contacts": True,
            "commitments": True,
        },
        policy_map={
            "concerns": 0,
            "objections": 1,
            "briefs": 1,
            "ai_usage": 1,
            "deal_events": 1,
            "contacts": 1,
            "deal_contacts": 0,
            "commitments": 1,
        },
        grants_map={
            "concerns": [],
            "objections": [],
            "briefs": [],
            "ai_usage": [("authenticated", "SELECT")],
            "deal_events": [],
            "contacts": [],
            "deal_contacts": [("anon", "SELECT")],
            "commitments": [],
        },
    )
    bad_check = check_postgres_rls_and_grants(broken, "dealmind")
    assert bad_check["status"] == "failed"
    assert "briefs: RLS is disabled" in bad_check["detail"]
    assert "concerns: no RLS policy found" in bad_check["detail"]
    assert "ai_usage: direct grants remain (authenticated:SELECT)" in bad_check["detail"]
    assert "contacts: RLS is disabled" in bad_check["detail"]
    assert "deal_contacts: no RLS policy found" in bad_check["detail"]
    assert "deal_contacts: direct grants remain (anon:SELECT)" in bad_check["detail"]


def test_sqlite_refuses_relative_and_symlink_alias_to_source(tmp_path, capsys):
    source = tmp_path / "source.sqlite3"
    _seed_v2_sqlite(source, role="member")

    subdir = tmp_path / "nested"
    subdir.mkdir()
    relative_same = subdir / ".." / "source.sqlite3"
    exit_code = main([
        "--sqlite-path", str(source),
        "--copy-path", str(relative_same),
        "--backup-confirmed",
        "--format", "json",
    ])
    assert exit_code != 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["ok"] is False

    symlink = tmp_path / "source-link.sqlite3"
    try:
        symlink.symlink_to(source)
    except OSError:
        pytest.skip("Symlinks not permitted in this environment")

    exit_code = main([
        "--sqlite-path", str(source),
        "--copy-path", str(symlink),
        "--backup-confirmed",
        "--format", "json",
    ])
    assert exit_code != 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["ok"] is False


@pytest.mark.parametrize(
    ("source_url", "copy_url", "source_schema", "copy_schema"),
    [
        # Supabase direct host vs session/transaction pooler host for same project ref
        (
            "postgresql://postgres:secret@db.abcdefghijklmnop.supabase.co:5432/postgres",
            "postgresql://postgres.abcdefghijklmnop:other@aws-0-us-east-1.pooler.supabase.com:6543/postgres",
            "dealmind",
            "dealmind",
        ),
        # Supabase pooler vs direct (reversed), different schema/db/driver still same project ref
        (
            "postgres+psycopg://app.myprojref123:secret@aws-1-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require",
            "postgresql://postgres:other@db.MYPROJREF123.supabase.co:5432/staging",
            "dealmind",
            "dealmind_rehearsal",
        ),
        # Two different pooler regions/ports for same project ref
        (
            "postgresql://postgres.sameproj:secret@aws-0-us-east-1.pooler.supabase.com:5432/postgres",
            "postgresql://readonly.sameproj:other@aws-0-us-west-2.pooler.supabase.com:6543/postgres",
            "dealmind",
            "dealmind",
        ),
        # Loopback aliases
        (
            "postgresql://user:secret@localhost:5432/dealmind",
            "postgresql://user:other@127.0.0.1:5432/dealmind",
            "dealmind",
            "dealmind",
        ),
        (
            "postgresql://user:secret@127.0.0.1:5432/dealmind",
            "postgresql+psycopg://other:pw@[::1]:5432/dealmind?sslmode=disable",
            "dealmind",
            "dealmind",
        ),
        # Driver & query param differences on same host/db/schema
        (
            "postgres://user:secret@db.example.invalid:5432/prod?sslmode=require",
            "postgresql+psycopg://other:pw@db.example.invalid:5432/prod?connect_timeout=5",
            "dealmind",
            "dealmind",
        ),
    ],
)
def test_validate_postgres_copy_url_refuses_aliases_and_same_supabase_project(
    source_url, copy_url, source_schema, copy_schema,
):
    with pytest.raises(RehearsalError):
        validate_postgres_copy_url(source_url, copy_url, source_schema, copy_schema)


def test_validate_postgres_copy_url_accepts_different_supabase_projects():
    src, copy = validate_postgres_copy_url(
        "postgresql://postgres:secret@db.projalpha.supabase.co:5432/postgres",
        "postgresql://postgres.projbeta:other@aws-0-us-east-1.pooler.supabase.com:6543/postgres",
        "dealmind",
        "dealmind",
    )
    assert "secret" not in src
    assert "other" not in copy


@pytest.mark.parametrize(
    ("source_url", "copy_url", "source_schema", "copy_schema"),
    [
        # Missing host
        (
            "postgresql:///prod",
            "postgresql://user:pw@other.example.invalid/prod_copy",
            "dealmind",
            "dealmind",
        ),
        # Missing database
        (
            "postgresql://user:pw@db.example.invalid:5432/",
            "postgresql://user:pw@other.example.invalid:5432/prod_copy",
            "dealmind",
            "dealmind",
        ),
        # Unparseable Supabase pooler username (no project ref)
        (
            "postgresql://postgres:secret@aws-0-us-east-1.pooler.supabase.com:6543/postgres",
            "postgresql://postgres:other@db.otherproj.supabase.co:5432/postgres",
            "dealmind",
            "dealmind",
        ),
        # Query param host override
        (
            "postgresql://user:pw@db.example.invalid:5432/prod",
            "postgresql://user:pw@other.example.invalid:5432/prod_copy?host=db.example.invalid",
            "dealmind",
            "dealmind",
        ),
        # Query param hostaddr override
        (
            "postgresql://user:pw@db.example.invalid:5432/prod?hostaddr=10.0.0.1",
            "postgresql://user:pw@other.example.invalid:5432/prod_copy",
            "dealmind",
            "dealmind",
        ),
        # Query param dbname override
        (
            "postgresql://user:pw@db.example.invalid:5432/prod",
            "postgresql://user:pw@other.example.invalid:5432/prod_copy?dbname=prod",
            "dealmind",
            "dealmind",
        ),
        # Ambiguous comma-separated schema
        (
            "postgresql://user:pw@db.example.invalid:5432/prod",
            "postgresql://user:pw@other.example.invalid:5432/prod_copy",
            "dealmind,public",
            "dealmind",
        ),
    ],
)
def test_validate_postgres_copy_url_refuses_ambiguous_targets(
    source_url, copy_url, source_schema, copy_schema,
):
    with pytest.raises(RehearsalError):
        validate_postgres_copy_url(source_url, copy_url, source_schema, copy_schema)


def test_sqlite_rehearsal_runs_backfill_signals_idempotently(tmp_path, capsys):
    source = tmp_path / "source.sqlite3"
    copy = tmp_path / "copy.sqlite3"
    _seed_v2_sqlite(source, role="member")

    exit_code = main([
        "--sqlite-path", str(source),
        "--copy-path", str(copy),
        "--backup-confirmed",
        "--format", "json",
    ])
    assert exit_code == 0
    report = json.loads(capsys.readouterr().out)
    assert report["ok"] is True

    checks = {c["name"]: c["status"] for c in report["checks"]}
    assert checks["backfill_signals"] == "passed"

    backfill = report["backfill"]
    assert backfill["run1"]["processed_interactions"] == 1
    assert backfill["run1"]["concerns_created"] == 1
    assert backfill["run2"]["concerns_created"] == 0
    assert backfill["run2"]["objections_created"] == 0
    assert backfill["run2"]["signals_resolved"] == 0
    assert backfill["counts_after_run1"] == backfill["counts_after_run2"]
    assert backfill["counts_after_run1"]["concerns"] == 1
    assert report["row_counts"]["new_tables"]["concerns"] == 1

    # Source must remain untouched
    _, _, src_tables, _ = _sqlite_state(source)
    assert "concerns" not in src_tables


def test_sqlite_rehearsal_fails_when_backfill_errors(tmp_path, monkeypatch, capsys):
    import scripts.rehearse_migration as rehearsal_mod

    source = tmp_path / "source.sqlite3"
    _seed_v2_sqlite(source, role="member")

    def boom(_database):
        raise RuntimeError("backfill exploded")

    monkeypatch.setattr(rehearsal_mod, "run_backfill", boom)

    exit_code = main([
        "--sqlite-path", str(source),
        "--backup-confirmed",
        "--format", "json",
    ])
    assert exit_code != 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["ok"] is False
    assert "backfill" in payload["error"].lower()


def test_sqlite_rehearsal_fails_when_backfill_not_idempotent(tmp_path, monkeypatch, capsys):
    import scripts.rehearse_migration as rehearsal_mod
    from backend.app.services.signal_service import BackfillSummary

    source = tmp_path / "source.sqlite3"
    _seed_v2_sqlite(source, role="member")

    calls = {"n": 0}

    def flaky_backfill(_database):
        calls["n"] += 1
        return BackfillSummary(
            processed_interactions=1,
            concerns_created=1,
            objections_created=0,
            signals_resolved=0,
            skipped_existing=0,
        )

    monkeypatch.setattr(rehearsal_mod, "run_backfill", flaky_backfill)

    exit_code = main([
        "--sqlite-path", str(source),
        "--backup-confirmed",
        "--format", "json",
    ])
    assert exit_code != 0
    report = json.loads(capsys.readouterr().out)
    assert report["ok"] is False
    checks = {c["name"]: c["status"] for c in report["checks"]}
    assert checks["backfill_signals"] == "failed"
    assert calls["n"] == 2


def test_postgres_rehearsal_runs_backfill_and_records_report(monkeypatch):
    import scripts.rehearse_migration as rehearsal_mod
    from backend.app.services.signal_service import BackfillSummary

    calls = {"n": 0}

    class _FakeDb:
        def __init__(self, _settings):
            self.engine = type("E", (), {"dispose": lambda self: None})()

    def fake_run_backfill(_database):
        calls["n"] += 1
        if calls["n"] == 1:
            return BackfillSummary(
                processed_interactions=2,
                concerns_created=1,
                objections_created=1,
                signals_resolved=0,
                skipped_existing=0,
            )
        return BackfillSummary(
            processed_interactions=2,
            concerns_created=0,
            objections_created=0,
            signals_resolved=0,
            skipped_existing=2,
        )

    monkeypatch.setattr(rehearsal_mod, "Database", _FakeDb)
    monkeypatch.setattr(rehearsal_mod, "_snapshot_row_counts", lambda _e, _s, tables: {
        t: 1 for t in tables
    })
    monkeypatch.setattr(rehearsal_mod.command, "upgrade", lambda _cfg, _rev: None)
    monkeypatch.setattr(rehearsal_mod, "run_backfill", fake_run_backfill)
    monkeypatch.setattr(
        rehearsal_mod,
        "verify_database",
        lambda _e, _s, before, head: (
            [{"name": "alembic_head", "status": "passed", "detail": "ok"}],
            dict(before),
            {"concerns": 1, "objections": 1, "briefs": 0, "ai_usage": 0, "deal_events": 0, "contacts": 0, "deal_contacts": 0},
            head,
        ),
    )

    report = rehearse_postgres(
        "postgresql://user:secret@db.alpha.supabase.co:5432/postgres",
        "postgresql://user:other@db.beta.supabase.co:5432/postgres",
        backup_gate={"status": "passed", "mode": "confirmed"},
        pre_cloned=True,
    )
    assert report["ok"] is True
    assert calls["n"] == 2
    assert report["backfill"]["run1"]["concerns_created"] == 1
    assert report["backfill"]["run2"]["concerns_created"] == 0
    checks = {c["name"]: c["status"] for c in report["checks"]}
    assert checks["backfill_signals"] == "passed"



