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
    _expected_head,
    check_postgres_rls_and_grants,
    main,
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
    assert not ({"concerns", "objections", "briefs", "ai_usage", "deal_events"} & src_tables)

    copy_version, copy_roles, copy_tables, copy_fks = _sqlite_state(copy)
    assert copy_version == report["alembic_head"]["expected"]
    assert copy_roles == ["rep"]
    assert {"concerns", "objections", "briefs", "ai_usage", "deal_events"} <= copy_tables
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
    tables = ("concerns", "objections", "briefs", "ai_usage", "deal_events")
    healthy = _FakePgConnection(
        rls_map={t: True for t in tables},
        policy_map={t: 1 for t in tables},
        grants_map={t: [] for t in tables},
    )
    ok_check = check_postgres_rls_and_grants(healthy, "dealmind")
    assert ok_check["status"] == "passed"

    broken = _FakePgConnection(
        rls_map={"concerns": True, "objections": True, "briefs": False, "ai_usage": True, "deal_events": True},
        policy_map={"concerns": 0, "objections": 1, "briefs": 1, "ai_usage": 1, "deal_events": 1},
        grants_map={
            "concerns": [],
            "objections": [],
            "briefs": [],
            "ai_usage": [("authenticated", "SELECT")],
            "deal_events": [],
        },
    )
    bad_check = check_postgres_rls_and_grants(broken, "dealmind")
    assert bad_check["status"] == "failed"
    assert "briefs: RLS is disabled" in bad_check["detail"]
    assert "concerns: no RLS policy found" in bad_check["detail"]
    assert "ai_usage: direct grants remain (authenticated:SELECT)" in bad_check["detail"]



