import json
from uuid import uuid4

import httpx
import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import func, select

from backend.app.config import Settings
from backend.app.database import Database
from scripts.seed_users import HERE, ProvisionError, read_links, read_users, run


def test_ten_accounts_are_seeded_in_separate_workspaces_and_rerun_is_idempotent(tmp_path):
    people = read_users(HERE / "users.example.csv")
    settings = Settings(
        _env_file=None, supabase_db_url=None, sqlite_path=tmp_path / "seed.sqlite3",
    )
    config = Config(str(HERE.parent / "backend" / "alembic.ini"))
    config.attributes["settings"] = settings
    command.upgrade(config, "head")
    database = Database(settings)
    accounts = {}
    links = tmp_path / "account-links.csv"
    generated = []
    redirect = "https://app.example.invalid/reset-password"

    def fake_supabase(request):
        route = request.url.path
        if route == "/auth/v1/settings":
            return httpx.Response(200, json={
                "disable_signup": True, "external": {"anonymous_users": False, "email": True},
            })
        if route == "/auth/v1/admin/users" and request.method == "GET":
            return httpx.Response(200, json={"users": list(accounts.values())})
        if route == "/auth/v1/admin/users":
            body = json.loads(request.content)
            assert set(body) == {"email", "email_confirm"}
            entry = accounts[body["email"]] = {"id": str(uuid4()), "email": body["email"]}
            return httpx.Response(200, json=entry)
        assert route == "/auth/v1/admin/generate_link"
        assert request.url.params["redirect_to"] == redirect
        body = json.loads(request.content)
        assert body["type"] == "recovery"
        generated.append(body["email"])
        return httpx.Response(200, json={"action_link": f"https://auth.example.invalid/setup/{len(generated)}"})

    try:
        with httpx.Client(base_url="https://auth.example.invalid/auth/v1/", transport=httpx.MockTransport(fake_supabase)) as client:
            assert run(people, database, client, redirect, links_path=links) == (10, 10)
            assert run(people, database, client, redirect, links_path=links) == (0, 0)
            assert run(people, database, client, redirect, links_path=links, refresh_links=True) == (0, 10)
        assert len(accounts) == len(read_links(links)) == 10
        with database.engine.connect() as connection:
            assert connection.scalar(select(func.count()).select_from(database.workspaces)) == 10
            assert connection.scalar(select(func.count()).select_from(database.profiles)) == 10
            for table, expected in ((database.deals, 8), (database.interactions, 18)):
                counts = connection.execute(select(
                    table.c.workspace_id, func.count(), func.count(func.distinct(table.c.id)),
                ).group_by(table.c.workspace_id)).all()
                assert len(counts) == 10
                assert all(count == distinct == expected for _, count, distinct in counts)
    finally:
        database.engine.dispose()


def test_rejects_duplicate_csv_accounts(tmp_path):
    path = tmp_path / "users.csv"
    path.write_text(
        "name,email,company,role\nOne,a@example.invalid,First,owner\nTwo,A@example.invalid,Second,owner\n",
        encoding="utf-8",
    )
    with pytest.raises(ProvisionError, match="Duplicate account on CSV line 3"):
        read_users(path)


def test_accepts_owner_manager_rep_and_rejects_member(tmp_path):
    valid = tmp_path / "valid.csv"
    valid.write_text(
        "name,email,company,role\n"
        "Owner User,owner@example.invalid,Co,owner\n"
        "Manager User,manager@example.invalid,Co,manager\n"
        "Rep User,rep@example.invalid,Co,rep\n",
        encoding="utf-8",
    )
    people = read_users(valid)
    assert [person.role for person in people] == ["owner", "manager", "rep"]

    legacy = tmp_path / "legacy.csv"
    legacy.write_text(
        "name,email,company,role\n"
        "Old Member,old@example.invalid,Co,member\n",
        encoding="utf-8",
    )
    with pytest.raises(ProvisionError, match="CSV line 2"):
        read_users(legacy)


def test_provisioning_stops_while_public_signup_is_enabled():
    def fake_supabase(request):
        assert request.method == "GET" and request.url.path.endswith("/settings")
        return httpx.Response(200, json={"disable_signup": False, "external": {"email": True}})

    with httpx.Client(base_url="https://auth.example.invalid/auth/v1/", transport=httpx.MockTransport(fake_supabase)) as client:
        with pytest.raises(ProvisionError, match="Disable public signup"):
            run([], None, client, "https://app.example.invalid/reset-password")
