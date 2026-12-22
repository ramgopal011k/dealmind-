# Persist concerns, objections, and commitments instead of recomputing from text

DealMind previously derived **Concerns**, **Objections**, and risk signals dynamically by running regexes over every **Interaction** in a **Workspace** on each list and dashboard request. We decided to persist **Concerns**, **Objections**, and **Commitments** as first-class workspace-scoped records storing their verbatim quote, source **Interaction** ID, status, optional owner, and optional due date, rather than keeping them ephemeral with a separate override table.

## Considered Options

- **Keep regex recomputation on read + resolution override table**: zero new signal tables, but keeps full-table interaction scans on dashboard/list loads, complicates manual edits and false-positive dismissal, and cannot cleanly model **Commitments** with due dates.
- **Persist first-class signal and commitment tables (chosen)**: enables manual resolution (`open`/`resolved`), false-positive dismissal, due dates, and indexed list/dashboard queries without scanning full interaction histories.

## Consequences

- Extraction runs when an **Interaction** is saved (and via a deterministic fallback if AI is unavailable or quota-limited), never on read paths.
- Manual status changes and edits persist independently of future re-extractions and are preserved rather than overwritten.
- `GET /api/deals` and `GET /api/dashboard` read counts and open blockers from indexed rows instead of loading all interaction bodies.
