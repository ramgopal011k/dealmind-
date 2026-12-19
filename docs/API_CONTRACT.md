# DealMind API contract

This contract describes the FastAPI endpoints on the private-accounts branch and the requirements of the React client. See [workspace isolation](ISOLATION.md) for migration and access checks and the [frontend analysis](../backend/docs/FRONTEND_ANALYSIS.md) for the screen and component inventory.

## Connection and conventions

- The frontend uses `VITE_API_BASE_URL` and defaults to `http://localhost:8000`. The deployed Vercel build uses a same-origin API. FastAPI provides interactive docs at `/docs` and OpenAPI at `/openapi.json`.
- The API accepts JSON. The health endpoint is public. All account data endpoints require a verified Supabase bearer token and an active workspace profile. See [sign-in and account setup](AUTH.md). CORS allows configured frontend origins, `GET`, `POST`, `PATCH`, and `DELETE`, and the `Authorization` and `Content-Type` request headers. Set `CORS_ORIGINS` to a comma-separated list of origins including ports.
- The public `/demo` route uses fictional data stored in the browser and never falls back from a private API request. The live adapter normalizes camelCase and snake_case response fields and converts record IDs to strings for links and timeline matching.
- Money values are INR numbers. Deal and interaction IDs are UUID strings in requests and responses, including finding and risk `source_interaction_ids`. Demo IDs such as `deal-acme` and `INT-1046` belong to separate browser fixtures. Response timestamps are ISO 8601 UTC.

## Endpoints

| Method and path | Request body | Success |
| --- | --- | --- |
| `GET /api/health` | None | 200, `{"status":"ok","service":"DealMind API"}` |
| `GET /api/me` | None | 200, authenticated profile `id`, `workspace_id`, `workspace_name`, `email`, `full_name`, and `role` |
| `GET /api/dashboard` | None | 200, `metrics`, `deals`, `interactions`, `pipeline`, and `priority_deals` |
| `GET /api/intelligence` | None | 200, portfolio `deals`, `concerns`, `objections`, recent `interactions`, and `memory_sync` counts |
| `GET /api/deals?search=acme` | None | 200, newest-created deals first. Optional case-insensitive search by company or owner. |
| `POST /api/deals` | `{"company":"Acme","value":25000,"stage":"Discovery","status":"New"}` | 201, deal summary |
| `GET /api/deals/{deal_id}` | None | 200, summary with `interactions`, `concerns`, `objections`, and `risks` |
| `GET /api/deals/{deal_id}/interactions` | None | 200, original interactions in insertion order |
| `POST /api/deals/{deal_id}/interactions` | `{"type":"call","title":"Security review","content":"The buyer asked about security."}` | 201, saved interaction |
| `GET` and `POST /api/deals/{deal_id}/notes` | Same as interactions | Aliases for the list and create routes |
| `GET /api/deals/{deal_id}/risks` | None | 200, risk signals with source IDs |
| `POST /api/deals/{deal_id}/briefing` | None | 200, meeting briefing with citations |
| `POST /api/deals/{deal_id}/ask` | `{"question":"Why was the purchase postponed?"}` | 200, answer and evidence |

List and object responses are returned directly. The frontend also accepts response envelopes such as `{"deals": [...]}` and `{"deal": {...}}` where its adapter supports them. Empty arrays use `[]`.

## Deals, interactions, and dashboard

- Deal creation accepts `company` or `company_name`, and `value` or `deal_value`. The live frontend sends `company`, `value`, `stage`, and `status`. Optional fields are `owner_id` (also accepted as `owner`), `industry`, `location`, `employees`, `website`, `summary`, and `health_score`. The API rejects undeclared fields, including attempts to supply `workspace_id`. Values are nonnegative with up to two decimal places and ten digits before the decimal. Responses include the normalized fields, `id`, `created_at`, `updated_at`, and `owner_name` when assigned.
- Summaries also include `currency` (INR), `recorded_status`, `last_interaction_at`, `interaction_count`, `open_concerns`, `open_objections`, and `risk_level`. High-risk open deals display `At Risk` and retain the entered status in `recorded_status`. The other risk levels are `Low` and `Medium`.
- Interaction creation accepts `type` or `interaction_type` (default `note`), an optional `title`, and `content` of up to 10,000 characters. Optional `date` is an ISO 8601 date-time with a timezone. The server uses the current time when it is omitted. Responses include `id`, `deal_id`, `interaction_type`, `title`, `content`, `timestamp`, `memory_status`, and `memory_sync_status`. The latter reports the external sync state (`pending`, `synced`, `failed`, or `not_configured`). For `not_configured`, the UI badge reports `synced` to indicate availability in the original-record fallback.
- Dashboard metrics are `total_deals`, open `pipeline_value`, `at_risk_deals`, `value_at_risk` for high-risk open deals, `recent_activity` over seven days, and `won_value`. The dashboard returns up to six recent interactions with `company_name`, stage totals, and up to eight priority deals with their risk reasons. Priorities sort by severity, open objections, and deal value.
- Intelligence adds `deal_id` to portfolio concern and objection signals, returns the 50 latest interactions, and reports lifetime interaction counts by external memory state in `memory_sync`. A memory service that was never configured counts separately from successful syncs. The Intelligence screen uses the workspace-specific endpoint for deals, concerns, objections, interactions, and `memory_sync`. The dashboard adapter displays `value_at_risk` and `priority_deals`.
- Risk cues include possible unresolved objections, negative feedback, at least two interactions mentioning delays in 30 days, and follow-up gaps over 14 days on open deals. A generic use of “blocked” does not trigger an objection. An explicit resolution for a recognized topic clears that topic. The entered deal status remains available in `recorded_status` regardless of computed risk. Review heuristic cues against the cited interactions.

## Briefing and Q&A

A briefing returns `deal_id`, `generated_at`, `risk_level`, `customer_overview`, `previous_concerns`, `unresolved_objections`, `recent_developments`, `suggested_questions`, `recommendations`, `references`, and `supporting_interaction_ids`. Briefing risk levels are `low`, `medium`, and `high`. Concerns and objections have a `label` and `source_interaction_ids`. Developments, questions, and recommendations are string arrays.

Q&A accepts a nonempty question of up to 2,000 characters. The response contains `deal_id`, `answer`, `evidence`, and `supporting_interaction_ids`. An unsupported question receives `The available records do not establish the answer.` with empty evidence arrays.

Evidence and reference objects contain `interaction_id`, `quote`, `date`, and `type`. The backend checks quote text and IDs against original notes from the deal. It can match typographic hyphens and quotes and then returns the stored characters. Individual unsupported findings or suggestions are omitted when other evidence survives validation. Suggestions are advice. The context includes up to 20 original interactions within a 60,000-byte interaction-content budget. When configured, Hindsight can prioritize relevant originals from the same deal alongside recent records.

Citation IDs must match the corresponding timeline record so the frontend can jump to it. The adapter accepts either an ID string or an evidence object. Q&A uses plain text, with newline-separated paragraphs and lines beginning with `• ` for bullets.

## Errors and configuration

Missing deals return 404 with `{"detail":"Deal not found"}`. Validation errors return 422. Groq throttling returns 429 and includes `Retry-After` when Groq supplies a valid delay. Within the request budget, the backend can retry once after a delay of up to two seconds or after Groq reports malformed generated JSON. Database and other Groq availability errors return 503. Invalid AI formatting or a response with evidence that all fails verification returns 502. Briefing and Q&A requests with interaction history require a Groq key.

## Deal and interaction values

The frontend and backend use these deal and timeline values.

| Field | Values |
| --- | --- |
| Deal stage | Discovery, Qualification, Proposal, Negotiation, Closed Won, Closed Lost |
| Deal status | New, On Track, At Risk, Stalled, Won, Lost |
| Interaction type | `note`, `call`, `email`, `meeting` |

An owner must be a profile in the current workspace. An unassigned owner or unscored deal can use `null`. Health scores range from 0 to 100. The current frontend adapter displays zero as unscored. The UI can also display optional interaction author, duration in minutes, and tags.

The [browser demo fixtures](../frontend/src/services/demo.js) show the sample portfolio and timeline. Acme Technologies is a ₹15,00,000 Proposal-stage deal marked At Risk. Its fixtures cover security sign-off, data residency, budget postponement, and a pilot follow-up. The portfolio includes deals across stages and timeline examples for synced, pending, and failed memory states.
