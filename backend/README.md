# DealMind backend

Run from the repository root on Windows with Python 3.12 and Node.js installed.

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
if (!(Test-Path -LiteralPath .env)) { Copy-Item .env.example .env }
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m app.backfill_signals
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Running `python -m app.backfill_signals` is a required, idempotent migration step after `alembic upgrade head` to populate persisted concerns and objections from existing interactions (it is safe to rerun and optionally accepts `--workspace-id <uuid>`).

Set `GROQ_API_KEY` in `backend/.env` before starting Uvicorn to enable briefing and Q&A for recorded interactions. The default model is `openai/gpt-oss-20b`. Model overrides must support strict structured outputs. [Groq quickstart](https://console.groq.com/docs/quickstart) · [Structured outputs](https://console.groq.com/docs/structured-outputs)

In a second terminal, run the existing frontend from a full checkout of the backend branch.

```powershell
cd frontend
npm ci
npm run dev
```

The API is available at `http://localhost:8000/docs`. Account routes require a verified Supabase bearer token and an active workspace profile. See [sign-in and account setup](../docs/AUTH.md). The backend tests exercise deals, interactions, and AI workflows with disposable workspaces.

## Storage and memory

The default local database is `backend/dealmind.sqlite3`. It persists across restarts on the same disk. To use Supabase PostgreSQL, set `SUPABASE_DB_URL` in `backend/.env` to the session pooler connection string from the Supabase Connect dialog. Include `sslmode=require` and run the migration with a privileged database role. Each storage mode has its own data. [Supabase connection options](https://supabase.com/docs/guides/database/connecting-to-postgres)

Set `HINDSIGHT_API_KEY` in `backend/.env` and restart the API to enable Hindsight. `HINDSIGHT_API_URL` defaults to `https://api.hindsight.ai`. Each deal gets its own memory bank when a new note is indexed. The original note is saved first, so a failed Hindsight request still leaves the note available for briefing and Q&A. Existing notes stay available in the database. [Hindsight Python SDK](https://docs.hindsight.ai/cloud/python-sdk/)

With Hindsight enabled, the API sends new interaction text and timestamps to Hindsight and can recall relevant original note IDs for a briefing or question. DealMind checks those IDs against the requested deal's database records and uses those records as evidence. Groq generates the briefing and answer, so it still needs its own key.

The browser demo uses sample data. When an authenticated workspace is connected and Groq is enabled, the API sends recent interactions and deal context from that workspace to Groq for processing.

[Frontend analysis](docs/FRONTEND_ANALYSIS.md) · [API contract](../docs/API_CONTRACT.md) · [Workspace isolation](../docs/ISOLATION.md)
