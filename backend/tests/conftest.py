from datetime import UTC, datetime
from uuid import UUID

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from app.config import BACKEND_DIR, Settings
from app.database import Database, current_workspace
from app.main import create_app


TEST_WORKSPACE = UUID(int=1)
DEAL_INPUT = {
    "company_name": "Acme",
    "deal_value": 25000.55,
    "stage": "Qualification",
    "status": "On Track",
}


@pytest.fixture
def empty_settings(tmp_path):
    return Settings(
        _env_file=None,
        supabase_db_url=None,
        supabase_url=None,
        groq_api_key=None,
        hindsight_api_key=None,
        sqlite_path=tmp_path / "dealmind.sqlite3",
        cors_origins="http://localhost:5173",
    )


def migrate(settings, revision="head"):
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.attributes["settings"] = settings
    command.upgrade(config, revision)


def add_workspace(settings, workspace_id, name="Test workspace"):
    database = Database(settings)
    try:
        with database.engine.begin() as connection:
            connection.execute(database.workspaces.insert().values(
                id=workspace_id, name=name, created_at=datetime.now(UTC),
            ))
    finally:
        database.engine.dispose()


@pytest.fixture
def settings(empty_settings):
    migrate(empty_settings)
    add_workspace(empty_settings, TEST_WORKSPACE)
    return empty_settings


def workspace_client(settings, workspace_id=TEST_WORKSPACE):
    app = create_app(settings)
    app.dependency_overrides[current_workspace] = lambda: workspace_id
    return TestClient(app)


@pytest.fixture
def client(settings):
    with workspace_client(settings) as client:
        yield client


def post_deal(client, **changes):
    response = client.post("/api/deals", json={**DEAL_INPUT, **changes})
    assert response.status_code == 201, response.text
    return response.json()


def post_note(client, deal_id, content, **extra):
    response = client.post(
        f"/api/deals/{deal_id}/notes", json={"content": content, **extra}
    )
    assert response.status_code == 201, response.text
    return response.json()
