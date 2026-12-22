from conftest import workspace_client

from app.config import Settings


VERCEL_ORIGIN = "https://dealmind-peach.vercel.app"
PREVIEW_ORIGIN = "https://dealmind-preview.vercel.app"


def test_health_and_cors_for_vercel_origin(settings):
    deploy_settings = settings.model_copy(
        update={"cors_origins": f"{VERCEL_ORIGIN}, {PREVIEW_ORIGIN}"}
    )

    with workspace_client(deploy_settings) as client:
        health = client.get("/api/health", headers={"Origin": VERCEL_ORIGIN})
        assert health.status_code == 200
        assert health.json() == {"status": "ok", "service": "DealMind API"}
        assert health.headers["access-control-allow-origin"] == VERCEL_ORIGIN
        assert "no-store" not in health.headers.get("cache-control", "")

        blocked = client.get("/api/health", headers={"Origin": "https://untrusted.example"})
        assert blocked.status_code == 200
        assert "access-control-allow-origin" not in blocked.headers

        preflight = client.options(
            "/api/deals",
            headers={
                "Origin": PREVIEW_ORIGIN,
                "Access-Control-Request-Method": "PATCH",
                "Access-Control-Request-Headers": "Authorization, Content-Type",
            },
        )
        assert preflight.status_code == 200
        assert preflight.headers["access-control-allow-origin"] == PREVIEW_ORIGIN
        allow_methods = preflight.headers["access-control-allow-methods"]
        assert "PATCH" in allow_methods
        assert "GET" in allow_methods
        assert "POST" in allow_methods
        allow_headers = preflight.headers["access-control-allow-headers"].lower()
        assert "authorization" in allow_headers
        assert "content-type" in allow_headers


def test_container_serves_only_api_routes(settings):
    deploy_settings = settings.model_copy(update={"cors_origins": VERCEL_ORIGIN})

    with workspace_client(deploy_settings) as client:
        assert client.get("/").status_code == 404
        assert client.get("/deals").status_code == 404
        assert client.get("/api/health").status_code == 200


def test_allowed_origins_trims_whitespace_and_ignores_empty_entries():
    cfg = Settings(
        _env_file=None,
        cors_origins=f" {VERCEL_ORIGIN} , , {PREVIEW_ORIGIN} ",
    )
    assert cfg.allowed_origins == [VERCEL_ORIGIN, PREVIEW_ORIGIN]
