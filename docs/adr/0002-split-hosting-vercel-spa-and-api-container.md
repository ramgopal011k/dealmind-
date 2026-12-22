# Split production hosting between Vercel SPA and a FastAPI container

DealMind previously had no committed deployment config (`Dockerfile`, `vercel.json`, or `render.yaml`) and `backend/app/main.py` serves only `/api/*` JSON routes with CORS. We decided to deploy the Vite SPA on Vercel (`frontend/vercel.json`) and the FastAPI backend as a standalone container (`backend/Dockerfile` on Render/Railway/Fly), rather than serving both from a single container or Vercel's Python runtime.

## Considered Options

- **Split hosting: Vercel SPA + FastAPI container (chosen)**: matches the existing repository architecture (`backend/app/main.py` is API-only and `frontend` deploys to `dealmind-peach.vercel.app`), keeps Python background tasks and dependencies off serverless limits, and isolates frontend previews from API deploys.
- **Single container serving API + built Vite `dist/`**: avoids CORS configuration, but requires routing the existing Vercel domain through a container host and couples UI and API deploys.
- **Vercel Python runtime serving both**: keeps one host, but constrains FastAPI background brief regeneration, timeouts, and Python dependency packaging.

## Consequences

- `CORS_ORIGINS` on the API host must include the production Vercel domain (and preview domains if needed), while the frontend sets `VITE_API_BASE_URL` to the API host.
- `frontend/vercel.json` must rewrite client-side routes to `/index.html` without catching `/api/*` paths (in case a same-origin proxy is ever used).
- Database migrations (`alembic upgrade head`) run against the target Postgres database independently of frontend deployments.
