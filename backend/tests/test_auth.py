import json
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from jwt import PyJWKClient, encode
from jwt.algorithms import ECAlgorithm

from app.main import create_app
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
                    "full_name": name, "role": "member", "active": active, "created_at": now,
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
        "email": "one@example.invalid", "full_name": "First user", "role": "member",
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
