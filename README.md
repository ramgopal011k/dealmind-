# DealMind — AI Sales Intelligence

DealMind helps B2B sales teams remember every customer conversation, surface risk and walk into
the next meeting prepared. This repository currently contains the **frontend** (`frontend/`), built
on branch `frontend`, plus the proposed backend contract in [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md).

> Backend is developed separately. The frontend talks only to `VITE_API_BASE_URL` and falls back to a
> clearly labelled **Demo mode** (fictional sample data, stored in the browser) when the API is not
> reachable — so the product can be demoed end-to-end today and switches to live data automatically
> once the backend answers `GET /api/health`.

---

## Run it

```bash
cd frontend
npm install
npm run dev          # http://localhost:5173
```

Optional `frontend/.env`:

```bash
VITE_API_BASE_URL=http://localhost:8000
```

- **Backend running at that URL →** the app reads and writes live data (sidebar shows "Live API connected").
- **Backend not running →** amber "Demo mode" banner + "SAMPLE DATA" chips; everything is still interactive
  (create deal, log interaction with reload persistence, generate briefing, ask questions with citations).

Production build: `npm run build` (output in `frontend/dist`), preview with `npm run preview`.

---

## Demo script (≈ 2 minutes)

1. **Dashboard `/`** — metrics, recent deals, pipeline by stage, recent interactions, at-risk opportunities.
2. Click **Acme Technologies** in Recent deals (or **Deals → Acme Technologies**).
3. **Deal details** shows overview, deal value ₹15,00,000, Proposal / At Risk, health, open concerns and objections.
4. In **AI meeting briefing** click **Generate briefing** → headline, customer overview, previous concerns,
   recent developments, unresolved objections, suggested questions, recommendations, supporting interactions.
5. Click **"What is the smallest pilot they can approve now?"** in the briefing → it is answered in
   **Ask DealMind** on the right, with evidence chips (`INT-1046` …).
6. Click any citation chip (`INT-…`) → timeline scrolls to and highlights that interaction.
7. In the **Interaction timeline** composer, type a note → **Log interaction** → toast, the timeline
   re-fetches and the new entry shows "Sync pending" (still there after a refresh).
8. **New deal** (topbar or Deals) → validation → create → lands on the new deal; log a note, generate
   its briefing, ask a question.
9. **Deals `/deals`** — search (synced to `?search=`), stage chips, status filter, sortable columns, responsive cards.
10. **AI Intelligence `/intelligence`** — value at risk, deals needing attention, recurring concerns, memory health.
11. **Settings `/settings`** — connection status/test, reset demo data, what is not implemented.

Try asking: *"What did this customer say about security?"*, *"Why was the purchase postponed?"*,
*"What objections remain unresolved?"*, *"What should I discuss in the next meeting?"*, *"What is the pricing?"*

---

## Repository layout

```
frontend/                 React + Vite + Tailwind v4 app
  src/services/api.js     the only place that knows backend URLs + normalisers + demo fallback
  src/services/demo.js    fictional seed data + local briefing/Q&A engine (demo mode only)
  src/components/         Shell (sidebar/topbar/search), Briefing, Timeline, AskPanel, Cite, primitives
  src/pages/              Dashboard, Deals, DealDetail, Intelligence, Settings, NotFound
  src/lib/                formatting, useAsync, useConnection
docs/API_CONTRACT.md      endpoints, payloads, seed expectations, aliases accepted, open items
```

## Backend integration requirements (summary)

Full details and payload examples: [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md).

| Method & path | Purpose |
| --- | --- |
| `GET /api/health` | Connection probe (must return 2xx) |
| `GET /api/dashboard` | Metrics, deals, recent interactions, pipeline stages |
| `GET /api/deals?search=` | Deal list |
| `POST /api/deals` | Create deal `{company, value, stage, status}` → returns `id` |
| `GET /api/deals/:id` | Deal + `interactions`, `concerns`, `objections` |
| `POST /api/deals/:id/interactions` | Add note/call/email/meeting |
| `POST /api/deals/:id/briefing` | Generate AI briefing with `references[].interactionId` |
| `POST /api/deals/:id/ask` | `{question}` → `{answer, evidence[], confidence}` |
| `GET /api/intelligence` *(optional)* | Cross-deal concerns/objections/interactions for `/intelligence` |

Also required: CORS for the frontend origin, JSON, and errors as `{ "detail": "…" }`. Responses may be
camelCase or snake_case — both are normalised.

## Verified so far

- `npm run build` succeeds.
- Browser E2E (headless Edge via Playwright, against `npm run dev`) — 22/22 checks in demo mode:
  routes, create-deal validation + creation, add interaction + reload persistence, briefing, chat with
  evidence, citation highlight, search/filter, global search, 404 deal, console free of unexpected errors.
- Same flows re-run in **live mode** against a throwaway mock of the contract using snake_case payloads:
  health probe, dashboard, list, create, add interaction, briefing normalisation, ask normalisation — pass.
- Visual QA at 1440×900 desktop and 390×844 mobile.

## Backend LLM configuration (Groq or OpenAI-compatible / Ollama)

By default, the backend uses Groq via `GROQ_API_KEY` and `GROQ_MODEL` (see [`backend/.env.example`](backend/.env.example)).
To use any OpenAI-compatible endpoint (including local Ollama), set:

```bash
LLM_BASE_URL=http://localhost:11434/v1
LLM_API_KEY=            # optional for local Ollama
LLM_MODEL=qwen3.5:4b
LLM_TIMEOUT_SECONDS=120   # default for custom endpoints (Groq stays at 15s)
LLM_REASONING_EFFORT=none # optional; sent only to custom endpoints (use "none" for Ollama reasoning models like qwen3.5:4b)
```

- When using Ollama, set Ollama's context length to **at least `32000`** (for example: `OLLAMA_CONTEXT_LENGTH=32000 ollama serve`) so long deal transcripts fit without truncation.
- For Ollama reasoning models (such as `qwen3.5:4b`), set `LLM_REASONING_EFFORT=none` to disable extended thinking tokens and avoid slow responses or timeouts.
- When `LLM_BASE_URL` is unset, **only** `GROQ_API_KEY` and `GROQ_MODEL` are used.
- API keys are never logged.
- Local models are experimental (`qwen3.5:4b` passed 1/3 Ask and 1/3 Brief).
- If the configured model does not support strict JSON schema output, `Ask` returns a clear 503 error message and `Brief` automatically falls back to the non-AI deterministic briefing.

## Not implemented (honestly marked in the UI)

- Notifications/alerts (bell opens an empty-state popover saying it is not connected).
- Editing deals or resolving objections (no PATCH endpoints yet).
- Authentication, user profile, team/seat management (static demo user; Settings says so).
- Pagination, interaction edit/delete, attachments, file uploads, dark/light theme switch.
- The demo-mode AI is a deterministic keyword engine over seed data, not an LLM; live mode delegates
  briefing and Q&A to the backend.
