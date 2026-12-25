# DealMind — AI Sales Intelligence

DealMind is a full-stack B2B sales memory and meeting-preparation app. It turns recorded calls,
emails, transcripts, and notes into auto-saved **Deal Briefs**, tracked **Concerns**, **Objections**,
and **Commitments**, and clickable verbatim **Customer Quotes** linked straight to the source
**Interaction**.

## What is in this repository

```
backend/          FastAPI API, SQLAlchemy + Alembic migrations (PostgreSQL / SQLite), pytest suite
frontend/         React + Vite + Tailwind v4 SPA, Vitest unit/integration tests, Playwright smoke test
scripts/          Account seeding and copy-database migration rehearsal scripts (+ pytest suite)
docs/             API contract, auth setup, isolation/RLS notes, and ADRs
.github/          GitHub Actions CI (backend tests, script tests, lint, build, Vitest, Playwright)
```

## Implemented features

- **Private workspaces & auth:** Supabase Auth (ES256/RS256 JWKS verification), optional self-service
  signup (`ALLOW_SELF_SIGNUP=true`, verified against confirmed non-anonymous `auth.users` rows),
  workspace-scoped PostgreSQL RLS isolation, and password reset flow.
- **Navigation & views:** `Today` (`/`), `Deals` (`/deals`), `Deal details` (`/deals/:id`),
  `Portfolio` (`/portfolio`), and `Settings` (`/settings`), plus the public browser-local `/demo` sandbox.
- **Evidence-first Briefs & Ask DealMind:** Auto-saved per-deal **Briefs** shared with the `Ask DealMind`
  slide-over drawer (`⌘J` / `Ctrl+J`), deterministic fallback on AI outage/quota exhaustion, and
  per-user daily UTC AI quotas (`30` Ask, `15` auto Brief, `10` manual Brief).
- **Deals, signals, contacts & commitments:** Create and edit deals (`PATCH`), resolve/dismiss/reopen
  **Concerns**, **Objections**, and **Commitments**, link **Contacts** with cross-deal speaker
  attribution, and inspect the deterministic **What changed** diff.
- **Transcript capture:** Paste or upload `.txt`, `.md`, `.vtt`, and `.srt` transcripts preserving speaker
  labels (256 KB stored limit).
- **Share & export:** Preview-first export modal for **Paper PDF** (`@media print`), **WhatsApp**, and
  **Slack** clipboard copy. Defaults include open objections (blockers), verified customer-speech quotes,
  and the deal link only; internal notes, risk levels, concerns, and full transcripts are off by default.
  Labeled `Internal - check before sharing with a customer`.
- **Live Nudges popover:** Bell popover powered by `GET /api/nudges` flagging stale active deals
  (14-day constant), overdue open commitments, and open high-risk objections.
- **Appearance:** Two calm themes — **Paper** (light default) and **Ink** (dark companion) — with
  `IBM Plex Sans`, `Newsreader`, and `IBM Plex Mono`.

## Local development

### Backend (`backend/`)

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate   |   macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
copy .env.example .env              # or cp .env.example .env
python -m alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

- Liveness check: `GET /api/health` → `200 {"status": "ok", "service": "DealMind API"}`.
- Readiness check: `GET /api/ready` → `200` when the database is reachable and Alembic migrations are
  at head; `503` otherwise.
- Without `SUPABASE_DB_URL`, the backend uses local SQLite (`SQLITE_PATH`, default `dealmind.sqlite3`).
- Private endpoints require a valid Supabase JWT when `SUPABASE_URL` is configured.

### Frontend (`frontend/`)

```bash
cd frontend
npm install
npm run dev                         # http://localhost:5173
```

Optional `frontend/.env`:

```bash
VITE_API_BASE_URL=http://localhost:8000
VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
```

- In local development (`npm run dev`), an unset `VITE_API_BASE_URL` defaults to `http://localhost:8000`.
- In **production builds** (`npm run build`), `VITE_API_BASE_URL` must be set explicitly — either to your
  API origin (e.g., `https://api.example.com`) or to an **empty string** (`VITE_API_BASE_URL=`) for
  same-origin hosting. If unset in a production build, the app refuses to call `localhost:8000` and
  shows a clear configuration error.
- Open `/demo` to explore the full UI with browser-local sample data and no Supabase or LLM keys.

## Backend LLM configuration (Groq or OpenAI-compatible / Ollama)

By default, the backend uses Groq via `GROQ_API_KEY` and `GROQ_MODEL` (see
[`backend/.env.example`](backend/.env.example)). To use an OpenAI-compatible endpoint (including local
Ollama), set:

```bash
LLM_BASE_URL=http://localhost:11434/v1
LLM_API_KEY=              # optional for local Ollama
LLM_MODEL=qwen3.5:4b      # required when LLM_BASE_URL is set
LLM_TIMEOUT_SECONDS=120   # default for custom endpoints (Groq stays at 15s)
LLM_REASONING_EFFORT=none # optional; sent only to custom endpoints (e.g. "none" for Ollama reasoning models)
```

- When using Ollama, set context length to **at least `32000`** (for example:
  `OLLAMA_CONTEXT_LENGTH=32000 ollama serve`).
- When `LLM_BASE_URL` is unset, only `GROQ_API_KEY` and `GROQ_MODEL` are used.
- When `LLM_BASE_URL` is set without `LLM_MODEL`, AI requests fail cleanly with `503` instead of
  falling back to `GROQ_MODEL`.
- API keys are never logged.
- Local models are experimental (`qwen3.5:4b` passed 1/3 Ask and 1/3 Brief).
- If the configured model does not support strict JSON schema output, `Ask` returns a clear `503` error
  and `Brief` automatically falls back to deterministic mode.

## Tests, lint & build

```bash
# Backend tests (from backend/)
python -m pytest -q

# Script tests (from repo root)
python -m pytest -q scripts/tests

# Frontend lint, build, unit tests & Playwright smoke (from frontend/)
npm run lint
npm run build
npm test
npm run test:e2e
```

## Deployment (split hosting)

See [`docs/AUTH.md`](docs/AUTH.md), [`docs/ISOLATION.md`](docs/ISOLATION.md), and
[`docs/adr/0002-split-hosting-vercel-spa-and-api-container.md`](docs/adr/0002-split-hosting-vercel-spa-and-api-container.md).

1. **Database & migrations:** Back up production, rehearse with `scripts/rehearse_migration.py`, then run
   `python -m alembic upgrade head` from `backend/`.
2. **Backend API container (`backend/Dockerfile`):** Set `SUPABASE_URL`, `SUPABASE_DB_URL`,
   `SUPABASE_DB_SCHEMA`, `CORS_ORIGINS` (exact Vercel SPA origin, no trailing slash), LLM env vars, and
   `ALLOW_SELF_SIGNUP`. Configure health/readiness probes on `GET /api/health` and `GET /api/ready`.
3. **Frontend SPA (Vercel, `frontend/vercel.json`):** Set `VITE_API_BASE_URL` (backend origin or empty
   for same-origin), `VITE_SUPABASE_URL`, and `VITE_SUPABASE_PUBLISHABLE_KEY`. The fallback rewrite
   excludes `/api/*`.

## Not yet implemented

- Role-gated **Manager view** inside `Portfolio` and workspace-configurable stale-deal threshold
  (currently uses a 14-day constant; tracked on Wave 3 ticket 16).
- Inbound per-deal email forwarding webhook (ticket 17).
- Read-only Google Calendar sync (ticket 18).
- Team invite flows, `DELETE` routes for deals/interactions/signals, and pagination.
