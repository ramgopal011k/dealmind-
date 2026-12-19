# DealMind checklist review

## Deployment findings

| Checklist item | What I verified |
| --- | --- |
| Hosted backend and demo mode | The [Vercel dashboard](https://dealmind-peach.vercel.app/) loaded against the live API. This deployment uses Supabase and a same-origin API. The frontend source still defaults to localhost for local development. |
| SPA refresh | A direct visit to a nested deal URL loaded the React app and displayed its live “Deal not found” state for the nonexistent deal ID. The deployment serves the SPA through FastAPI. The deployment wrapper and build configuration are local staging files, and the repository has no Dockerfile. |
| Branches and contracts | GitHub's `frontend` commit `9a21768` is an ancestor of `codex/dealmind-backend` at `ded0ddb`, with an empty frontend diff. Both the frontend proposal in `docs/API_CONTRACT.md` and the implemented contract in `backend/docs/API_CONTRACT.md` exist on the backend branch. |
| Hosted authentication and providers | The deployed link opens without Vercel sign-in. The app still lacks user accounts, roles, and per-user limits. Production has a Groq secret for briefings and Q&A. Hindsight was tested locally and production uses the saved interaction history. |

## Frontend findings

| Area | What still needs frontend work |
| --- | --- |
| Dashboard | The pipeline footer is labeled “Weighted pipeline” but displays the raw value. The quarter badge and objection suffix are hardcoded. The “Needs you today” list and dedicated dashboard value-at-risk card are absent. The Intelligence screen already has a value-at-risk card. |
| Deals | The stage filters omit Qualification and Closed Lost. The route reuses the deal detail component across IDs, so local briefing, chat, and composer state can carry over. Health score zero is normalized to null. Missing owner displays the “Unassigned” placeholder. |
| Error handling | The request adapter serializes structured 422 validation details as JSON text. A network failure switches to demo mode and displays the demo banner. HTTP errors and request timeouts follow separate paths. |
| Navigation and account | The notification UI has a dot and a placeholder panel. Search and modals handle Escape, while the other dropdowns lack a consistent Escape handler. Settings and the workspace sidebar use placeholder identity and seat values. Cmd/Ctrl+K global search already exists. |
| Portfolio Intelligence | The live view receives real deal summaries, so the at-risk deal list can work. The adapter supplies empty concerns, objections, and interactions arrays. It needs to consume the new Intelligence endpoint for the corresponding live sections. |
| Accessibility and layout | The muted `#6f7683` token has 4.10:1 contrast on `#101215` and 3.90:1 on `#15181c`, below the checklist's 4.5:1 target. The layout uses small text, an idle briefing, and a long stacked mobile flow with a menu rather than bottom navigation. |
| Existing demo features | Reset demo data is already available in Settings and the demo banner. Briefings already quote and link to source interactions. The proposed numbered citations, tighter briefing-and-Ask layout, additional scripted questions, and streaming are separate improvements. |

## Backend work started

- AI evidence tolerates typographic hyphens and quotes while returning the exact stored text. Unsupported items are excluded if other sources pass verification. A response with no valid evidence still fails closed.
- Groq throttling now yields HTTP 429 and a retry hint when available. A short provider-requested delay or provider-rejected generated JSON can trigger one bounded retry. Workspace-level rate limiting remains open.
- Calendar phrases such as “blocked off time” do not become objections. An explicit resolution clears a matching topic. The database retains the user-entered status in `recorded_status` and the UI-facing status can reflect derived risk.
- The dashboard API supplies an at-risk value and prioritized deals with reasons. The Intelligence API supplies portfolio concerns, objections, recent interactions, and explicit memory sync counts. These data fields await frontend wiring.
- `aiohttp` is now declared directly rather than being supplied solely by the Hindsight client dependency.

## Remaining backend and product work

- The list and dashboard still scan full portfolio interaction history. Persisted signals or a more selective query strategy are needed to reduce that work without dropping older unresolved objections.
- Deal and interaction editing and deletion, stage changes, tasks and due dates, contacts, CSV exchange, portfolio chat, briefing versioning and PDF export, and real notifications need product and API work.
- Reproducible Vercel build configuration in Git, migrations, CI, frontend tests, operational monitoring and backups, and an automated AI evaluation suite are missing. The local backend test suite covers persistent storage, AI citations, memory fallback, and the new regressions.
- App login and sign-out, teams and roles, per-user usage limits, feedback, redaction, onboarding, a light theme, policy pages, and calendar, email, and Slack integrations remain open. Billing depends on whether the product will charge users.
