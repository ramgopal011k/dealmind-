from sqlalchemy import update
from sqlalchemy.exc import OperationalError

from conftest import workspace_client


def test_health_stays_lightweight(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok", "service": "DealMind API"}


def test_ready_succeeds_when_db_reachable_and_migrations_current(client):
    res = client.get("/api/ready")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["status"] == "ready"
    assert body["service"] == "DealMind API"
    assert body["database"] == "ok"
    assert body["migrations"] == "current"


def test_ready_fails_when_migrations_are_behind(settings):
    with workspace_client(settings) as client:
        db = client.app.state.database
        with db.engine.begin() as conn:
            conn.exec_driver_sql("UPDATE alembic_version SET version_num = '0004_contacts'")
        res = client.get("/api/ready")
        assert res.status_code == 503, res.text
        body = res.json()
        assert body["status"] == "not_ready"
        assert "migration" in body["detail"].lower()


def test_ready_fails_when_database_is_unreachable(client, monkeypatch):
    def fail_connect():
        raise OperationalError("SELECT 1", {}, Exception("secret://user:pass@host/db"))

    monkeypatch.setattr(client.app.state.database.engine, "connect", fail_connect)
    res = client.get("/api/ready")
    assert res.status_code == 503, res.text
    body = res.json()
    assert body["status"] == "not_ready"
    assert "secret" not in res.text
    assert "pass" not in res.text
