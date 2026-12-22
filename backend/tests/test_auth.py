import json
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from jwt import PyJWKClient, encode
from jwt.algorithms import ECAlgorithm

from app.config import Settings
from app.database import Database
from app.main import create_app
from sqlalchemy import select
from conftest import DEAL_INPUT, TEST_WORKSPACE, add_workspace


ISSUER = "https://project.example.invalid/auth/v1"


@pytest.fixture
def signed_client(settings, monkeypatch):
    secret = ec.generate_private_key(ec.SECP256R1())
    public = json.loads(ECAlgorithm.to_jwk(secret.public_key()))
    public.update({"kid": "test-es256", "use": "sig", "alg": "ES256"})

    def fetch_keys(client):
        assert client.uri == f"{ISSUER}/.well-known/jwks.json"
        jwks = {"keys": [public]}
        client.jwk_set_cache.put(jwks)
        return jwks

    monkeypatch.setattr(PyJWKClient, "fetch_data", fetch_keys)
    configured = settings.model_copy(update={
        "supabase_url": "https://project.example.invalid",
        "cors_origins": "http://localhost:5173,https://app.example.invalid",
    })
    other_workspace = uuid4()
    add_workspace(settings, other_workspace, "Second workspace")
    user_id, other_id, inactive_id = uuid4(), uuid4(), uuid4()
    now = datetime.now(UTC)

    def signed(user, key=secret, **overrides):
        claims = {
            "sub": str(user), "aud": "authenticated", "iss": ISSUER, "role": "authenticated",
            "iat": now, "exp": now + timedelta(minutes=10),
            "user_metadata": {"workspace_id": str(other_workspace), "role": "owner"},
        }
        return {"Authorization": f"Bearer {encode({**claims, **overrides}, key, algorithm='ES256', headers={'kid': 'test-es256'})}"}

    with TestClient(create_app(configured)) as client:
        database = client.app.state.database
        with database.engine.begin() as connection:
            connection.execute(database.profiles.insert(), [
                {
                    "id": user, "workspace_id": workspace, "email": email,
                    "full_name": name, "role": "rep", "active": active, "created_at": now,
                }
                for user, workspace, email, name, active in (
                    (user_id, TEST_WORKSPACE, "one@example.invalid", "First user", True),
                    (other_id, other_workspace, "two@example.invalid", "Second user", True),
                    (inactive_id, TEST_WORKSPACE, "inactive@example.invalid", "Inactive user", False),
                )
            ])
        yield client, signed, user_id, other_id, inactive_id


def test_verified_token_selects_database_workspace_and_ignores_user_metadata(signed_client):
    client, signed, user_id, other_id, _ = signed_client
    first_headers = {**signed(user_id), "X-Workspace-ID": str(uuid4())}
    profile = client.get("/api/me", headers=first_headers)
    assert profile.status_code == 200
    assert profile.headers["cache-control"] == "private, no-store"
    assert profile.json() == {
        "id": str(user_id), "workspace_id": str(TEST_WORKSPACE), "workspace_name": "Test workspace",
        "workspace_timezone": "UTC",
        "email": "one@example.invalid", "full_name": "First user", "role": "rep",
    }
    own = client.post("/api/deals", headers=first_headers, json=DEAL_INPUT)
    other = client.post("/api/deals", headers=signed(other_id), json={**DEAL_INPUT, "company_name": "Other Company"})
    assert own.status_code == other.status_code == 201
    assert client.get("/api/deals", headers=first_headers).json() == [own.json()]
    assert client.get(f"/api/deals/{other.json()['id']}", headers=first_headers).status_code == 404


def test_rejects_invalid_tokens_and_inactive_or_missing_profiles(signed_client):
    client, signed, user_id, _, inactive_id = signed_client
    bad_tokens = [
        {},
        signed(user_id, key=ec.generate_private_key(ec.SECP256R1())),
        signed(user_id, exp=datetime.now(UTC) - timedelta(minutes=1)),
        signed(user_id, aud="another-audience"),
        signed(user_id, iss="https://other.example.invalid/auth/v1"),
        signed(user_id, role="service_role"),
        signed(user_id, is_anonymous=True),
        signed(user_id, sub="invalid"),
    ]
    for headers in bad_tokens:
        response = client.get("/api/me", headers=headers)
        assert response.status_code == 401
        assert response.headers["www-authenticate"] == "Bearer"
    for denied in (inactive_id, uuid4()):
        assert client.get("/api/me", headers=signed(denied)).status_code == 403
        assert client.get("/api/dashboard", headers=signed(denied)).status_code == 403


def test_cors_allows_authorization_from_configured_origins(signed_client):
    client, *_ = signed_client
    headers = {
        "Origin": "https://app.example.invalid",
        "Access-Control-Request-Method": "PATCH",
        "Access-Control-Request-Headers": "Authorization, Content-Type",
    }
    response = client.options("/api/deals", headers=headers)
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == headers["Origin"]
    assert "PATCH" in response.headers["access-control-allow-methods"]
    assert "DELETE" in response.headers["access-control-allow-methods"]
    assert "authorization" in response.headers["access-control-allow-headers"].lower()
    assert client.options("/api/deals", headers={**headers, "Origin": "https://other.example.invalid"}).status_code == 400


@pytest.fixture
def signup_client(settings, monkeypatch):
    secret = ec.generate_private_key(ec.SECP256R1())
    public = json.loads(ECAlgorithm.to_jwk(secret.public_key()))
    public.update({"kid": "test-es256", "use": "sig", "alg": "ES256"})

    def fetch_keys(client):
        jwks = {"keys": [public]}
        client.jwk_set_cache.put(jwks)
        return jwks

    monkeypatch.setattr(PyJWKClient, "fetch_data", fetch_keys)
    configured = settings.model_copy(update={
        "supabase_url": "https://project.example.invalid",
        "allow_self_signup": True,
    })
    now = datetime.now(UTC)

    def signed(user, **overrides):
        claims = {
            "sub": str(user), "aud": "authenticated", "iss": ISSUER, "role": "authenticated",
            "iat": now, "exp": now + timedelta(minutes=10),
        }
        return {"Authorization": f"Bearer {encode({**claims, **overrides}, secret, algorithm='ES256', headers={'kid': 'test-es256'})}"}

    with TestClient(create_app(configured)) as client:
        yield client, signed


def test_auth_config_endpoint_reflects_self_signup_flag(signed_client, signup_client):
    invite_only, *_ = signed_client
    public_signup, _ = signup_client
    assert invite_only.get("/api/auth/config").json() == {"self_signup": False}
    assert public_signup.get("/api/auth/config").json() == {"self_signup": True}


def test_self_signup_provisions_isolated_owner_workspaces(signup_client):
    client, signed = signup_client
    alice, bob = uuid4(), uuid4()
    alice_headers = signed(
        alice,
        email="alice@example.invalid",
        user_metadata={
            "full_name": "Alice Smith",
            "company_name": "Alice Corp",
            "workspace_id": str(TEST_WORKSPACE),
            "role": "member",
            "active": False,
        },
    )
    bob_headers = signed(
        bob,
        email="bob@example.invalid",
        user_metadata={"full_name": "Bob Jones"},
    )

    alice_me = client.get("/api/me", headers=alice_headers)
    alice_me_again = client.get("/api/me", headers=alice_headers)
    bob_me = client.get("/api/me", headers=bob_headers)

    assert alice_me.status_code == alice_me_again.status_code == bob_me.status_code == 200
    assert alice_me.json() == alice_me_again.json()
    assert alice_me.json()["workspace_id"] != str(TEST_WORKSPACE)
    assert alice_me.json()["workspace_id"] != bob_me.json()["workspace_id"]
    assert alice_me.json()["workspace_name"] == "Alice Corp"
    assert alice_me.json()["full_name"] == "Alice Smith"
    assert alice_me.json()["role"] == "owner"
    assert bob_me.json()["workspace_name"] == "Bob Jones's workspace"
    assert bob_me.json()["role"] == "owner"

    alice_deal = client.post("/api/deals", headers=alice_headers, json=DEAL_INPUT)
    assert alice_deal.status_code == 201
    assert client.get("/api/deals", headers=bob_headers).json() == []
    assert client.get(f"/api/deals/{alice_deal.json()['id']}", headers=bob_headers).status_code == 404

    with client.app.state.database.engine.connect() as connection:
        workspace_ids = connection.scalars(select(client.app.state.database.workspaces.c.id)).all()
    assert len(workspace_ids) == 3  # TEST_WORKSPACE + Alice + Bob


def test_self_signup_blocks_inactive_profile_and_missing_email(signup_client):
    client, signed = signup_client
    inactive_id = uuid4()
    now = datetime.now(UTC)
    with client.app.state.database.engine.begin() as connection:
        connection.execute(client.app.state.database.profiles.insert().values(
            id=inactive_id,
            workspace_id=TEST_WORKSPACE,
            email="inactive@example.invalid",
            full_name="Inactive user",
            role="rep",
            active=False,
            created_at=now,
        ))
    assert client.get("/api/me", headers=signed(inactive_id, email="inactive@example.invalid")).status_code == 403
    assert client.get("/api/me", headers=signed(uuid4())).status_code == 403


def test_supabase_db_schema_validation_and_database_wiring():
    cfg = Settings(_env_file=None, supabase_db_schema="dealmind_accounts")
    assert cfg.supabase_db_schema == "dealmind_accounts"

    for invalid in ("auth", "pg_catalog", "information_schema", "dealmind; DROP TABLE deals", "DealMind"):
        with pytest.raises(ValueError, match="SUPABASE_DB_SCHEMA"):
            Settings(_env_file=None, supabase_db_schema=invalid)

    pg_settings = Settings(
        _env_file=None,
        supabase_db_url="postgresql://user:pass@localhost:5432/postgres",
        supabase_db_schema="dealmind_accounts",
    )
    database = Database(pg_settings)
    try:
        assert database.schema == "dealmind_accounts"
        assert database.workspaces.schema == "dealmind_accounts"
        assert database.profiles.schema == "dealmind_accounts"
    finally:
        database.engine.dispose()
