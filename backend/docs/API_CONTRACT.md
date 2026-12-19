# DealMind API contract

This contract serves the published [frontend](FRONTEND_ANALYSIS.md) and preserves the original deal input names and note routes. The local UI defaults to `http://localhost:8000`. The Vercel build uses a same-origin API. FastAPI provides interactive docs at `/docs` and OpenAPI at `/openapi.json`.

| Method and path | Request body | Success |
| --- | --- | --- |
| `GET /api/health` | None | 200, `{"status":"ok","service":"DealMind API"}` |
| `GET /api/dashboard` | None | 200, `metrics`, `deals`, `interactions`, `pipeline`, and `priority_deals` |
| `GET /api/intelligence` | None | 200, portfolio `deals`, `concerns`, `objections`, recent `interactions`, and `memory_sync` counts |
| `GET /api/deals?search=acme` | None | 200, newest-created deals first. Optional case-insensitive company search. |
| `POST /api/deals` | `{"company":"Acme","value":25000,"stage":"Discovery","status":"New"}` | 201, deal summary |
| `GET /api/deals/{deal_id}` | None | 200, summary with `interactions`, `concerns`, `objections`, and `risks` |
| `GET /api/deals/{deal_id}/interactions` | None | 200, original interactions in insertion order |
| `POST /api/deals/{deal_id}/interactions` | `{"type":"call","title":"Security review","content":"The buyer asked about security."}` | 201, saved interaction |
| `GET` and `POST /api/deals/{deal_id}/notes` | Same as interactions | Aliases for the list and create routes |
| `GET /api/deals/{deal_id}/risks` | None | 200, risk signals with source IDs |
| `POST /api/deals/{deal_id}/briefing` | None | 200, meeting briefing with citations |
| `POST /api/deals/{deal_id}/ask` | `{"question":"Why was the purchase postponed?"}` | 200, answer and evidence |

Record IDs are positive integers. Finding and risk `source_interaction_ids` use their string form so the frontend can match timeline IDs. Response timestamps are ISO 8601 UTC. Empty arrays use `[]`.

## Deals, interactions, and dashboard

- Deal creation accepts `company` or `company_name`, and `value` or `deal_value`. Stage and status are nonempty strings. Values are nonnegative with up to two decimal places and ten digits before the decimal. Responses use `company_name`, `deal_value`, `stage`, `status`, `id`, and `created_at`.
- Summaries also include `currency` (INR), `recorded_status`, `last_interaction_at`, `interaction_count`, `open_concerns`, `open_objections`, and `risk_level`. High-risk open deals display `At Risk` and retain the entered status in `recorded_status`. The other risk levels are `Low` and `Medium`.
- Interaction creation accepts `type` or `interaction_type` (default `note`), an optional `title`, and `content` of up to 10,000 characters. Optional `date` is an ISO 8601 date-time with a timezone. The server uses the current time when it is omitted. Responses include `id`, `deal_id`, `interaction_type`, `title`, `content`, `timestamp`, `memory_status`, and `memory_sync_status`. The latter reports the external sync state (`pending`, `synced`, `failed`, or `not_configured`). For `not_configured`, the UI badge reports `synced` to indicate availability in the original-record fallback.
- Dashboard metrics are `total_deals`, open `pipeline_value`, `at_risk_deals`, `value_at_risk` for high-risk open deals, `recent_activity` over seven days, and `won_value`. The dashboard returns up to six recent interactions with `company_name`, stage totals, and up to eight priority deals with their risk reasons. Priorities sort by severity, open objections, and deal value.
- Intelligence adds `deal_id` to portfolio concern and objection signals, returns the 50 latest interactions, and reports lifetime interaction counts by external memory state in `memory_sync`. A memory service that was never configured counts separately from successful syncs.
- Risk cues include possible unresolved objections, negative feedback, at least two interactions mentioning delays in 30 days, and follow-up gaps over 14 days on open deals. A generic use of “blocked” does not trigger an objection. An explicit resolution for a recognized topic clears that topic. The entered deal status remains available in `recorded_status` regardless of computed risk. Review heuristic cues against the cited interactions.

## Briefing and Q&A

A briefing returns `deal_id`, `generated_at`, `risk_level`, `customer_overview`, `previous_concerns`, `unresolved_objections`, `recent_developments`, `suggested_questions`, `recommendations`, `references`, and `supporting_interaction_ids`. Briefing risk levels are `low`, `medium`, and `high`. Concerns and objections have a `label` and `source_interaction_ids`. Developments, questions, and recommendations are string arrays.

Q&A accepts a nonempty question of up to 2,000 characters. The response contains `deal_id`, `answer`, `evidence`, and `supporting_interaction_ids`. An unsupported question receives `The available records do not establish the answer.` with empty evidence arrays.

Evidence and reference objects contain `interaction_id`, `quote`, `date`, and `type`. The backend checks quote text and IDs against original notes from the deal. It can match typographic hyphens and quotes and then returns the stored characters. Individual unsupported findings or suggestions are omitted when other evidence survives validation. Suggestions are advice. The context includes up to 20 original interactions within a 60,000-byte interaction-content budget. When configured, Hindsight can prioritize relevant originals from the same deal alongside recent records.

## Errors and configuration

Missing deals return 404 with `{"detail":"Deal not found"}`. Validation errors return 422. Groq throttling returns 429 and includes `Retry-After` when Groq supplies a valid delay. Within the request budget, the backend can retry once after a delay of up to two seconds or after Groq reports malformed generated JSON. Database and other Groq availability errors return 503. Invalid AI formatting or a response with evidence that all fails verification returns 502. Set `CORS_ORIGINS` to a comma-separated list of frontend origins, including ports. Briefing and Q&A requests with interaction history require a Groq key.
