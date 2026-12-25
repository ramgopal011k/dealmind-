# Workspace isolation

DealMind stores account data in a shared database. Each workspace can have multiple profiles, and each profile belongs to one workspace. In PostgreSQL, the profile ID references a Supabase Auth user. The profile stores the role and active flag. PostgreSQL uses the existing `dealmind` schema.

## Request and data checks

- FastAPI verifies the bearer token via Supabase JWKS, loads the active database profile, and resolves the workspace via `current_workspace`. It creates a `WorkspaceDatabase` for that workspace. No request parameter, custom header, or JSON field can choose the workspace. Health checks stay public. [Sign-in and onboarding](AUTH.md)
- The repository scopes deal list, search, detail, notes, dashboard, Intelligence, risks, briefing, and Q&A queries by workspace. Deal routes look up the UUID within that workspace before fetching notes or calling AI. A foreign or missing deal returns the same `404`.
- Each deal, interaction, and memory bank has an indexed, required workspace foreign key. Composite foreign keys require a note or memory bank to have the same workspace as its deal and require a deal's owner to belong to that workspace. A profile from another workspace cannot be assigned as an owner.
- Hindsight lookup uses the deal UUID and workspace UUID. Recalled IDs only prioritize original notes already loaded for that deal. Records from elsewhere are discarded, and Groq citations must resolve to quotes in the loaded history. The Groq context omits the internal owner ID and profile name.
- The privileged backend connection enforces the scope in FastAPI. PostgreSQL also enables row-level security on all five application tables. Read policies allow authenticated users only their own active profile and its workspace rows. The migration revokes direct table privileges from `PUBLIC`, `anon`, and `authenticated`. Role changes go through privileged database access. [Supabase row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security)

## Database migration

Alembic revision `0001_legacy` creates the old schema on a fresh database or recognizes a matching unversioned schema. Revision `0002_workspaces` creates the workspace tables, copies the data, and replaces the old tables in one transaction. The app expects migrations to be run explicitly.

On an existing database, back up the database and pause the old app's writes before upgrading. Existing deals, notes, and memory banks go to a workspace named **Legacy DealMind data** with no assigned profile. A database administrator can later assign access after confirming ownership. Fresh databases start without sample deals or accounts.

The migration preserves deal and note content, record timestamps, memory sync states, and existing Hindsight bank IDs. Deal and note IDs become UUIDs, so integer deal URLs need new links. Legacy note IDs remain internal for old Hindsight references. The migration maps `Evaluation` to `Qualification` and `Open` or `Active` to `On Track`. It stops and rolls back if it finds a value it cannot map. Use the pre-migration backup if you need to restore the integer schema.

From `backend/`, activate the backend virtual environment and run:

```powershell
python -m alembic upgrade head
python -m pytest -q
```

Alembic uses the database in the backend settings. Use a disposable database for development and tests. The automated tests create temporary SQLite databases, override the identity dependency inside the test process, and cover same-workspace access, cross-workspace denials, memory context filtering, and migration from saved legacy records. SQLite verifies application scoping and foreign keys. PostgreSQL supplies row-level security.
