# Private DealMind sign-in and account setup

DealMind uses Supabase Auth for email and password sign-in. FastAPI validates each protected request with the Supabase project's asymmetric JWKS. It checks the signature, issuer, audience, expiry, and user ID, then loads the active profile from the database. A missing or invalid token receives `401`; a valid user without an active profile receives `403`. Roles and workspace membership come from the database. [Supabase JWT signing keys](https://supabase.com/docs/guides/auth/signing-keys)

## Configure one Supabase project

1. In Authentication settings, enable the email provider, disable public signups and anonymous sign-ins, and use an asymmetric signing key such as ES256 or RS256. The backend uses `/auth/v1/.well-known/jwks.json`. Projects still issuing HS256 tokens need to migrate their signing key before the private app can accept their tokens. [Supabase Auth settings](https://supabase.com/docs/guides/auth/general-configuration) · [Signing key migration](https://supabase.com/docs/guides/auth/signing-keys)
2. In Authentication URL Configuration, add the actual frontend origin as Site URL and allow that origin's exact `/reset-password` redirect URL. Add `http://localhost:5173/reset-password` only for local development. [Supabase redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)
3. Configure the backend with `SUPABASE_URL`, `SUPABASE_DB_URL`, and `CORS_ORIGINS`. List each permitted frontend origin without a trailing slash, for example `https://dealmind-peach.vercel.app,http://localhost:5173`. Apply the Alembic migrations from `backend/` with `python -m alembic upgrade head` after reviewing the [migration notes](ISOLATION.md).
4. Configure the frontend build with `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Set `VITE_API_BASE_URL` to the backend origin for separate hosting or an empty value for same-origin hosting. Browser variables contain only public configuration. [Supabase API keys](https://supabase.com/docs/guides/api/api-keys)

For each private request the browser sends its current access token as `Authorization: Bearer …`. `GET /api/me` supplies the name, company, and role shown in the workspace. Sign-out clears the browser session. The public `/demo` route uses an independent browser fixture store. An error on a private route never loads sample data in its place.

## Provision accounts

Use a private working copy of the repository outside synced or shared folders, with Node.js and the backend Python dependencies installed. The example CSV contains ten fictional accounts. Copy it to the ignored `scripts/users.csv`, then enter the intended account names, email addresses, companies, and roles (`owner` or `member`).

From the repository root in PowerShell, supply the Auth and database settings for the same project, then run:

```powershell
$env:SUPABASE_URL = 'https://YOUR-PROJECT.supabase.co'
$env:SUPABASE_DB_URL = Read-Host 'Supabase PostgreSQL connection string' -MaskInput
$env:SUPABASE_SERVICE_ROLE_KEY = Read-Host 'Supabase service-role key' -MaskInput
$env:DEALMIND_RESET_URL = 'https://YOUR-APP/reset-password'
python -m scripts.seed_users
```

Each new email gets an Auth user, its own workspace and profile, and independent copies of the eight sample deals and their interactions. The script leaves existing profiles and deals intact on reruns. If a run stops after creating an Auth user, rerun with the same CSV to finish its workspace and link.

The script generates one-time password setup links and stores them in the ignored `scripts/account-links.csv`. It does not send email or create passwords. Share each account's link privately with its intended recipient; opening it lets them choose their own password. Keep the link file on a trusted machine and remove it once the links have been handed off. Use `python -m scripts.seed_users --refresh-links` to replace the links for the listed accounts. Supabase's built-in email service has delivery restrictions, so this workflow hands off the generated links directly. [Supabase recovery link API](https://supabase.com/docs/reference/javascript/auth-admin-generatelink) · [Email delivery restrictions](https://supabase.com/docs/guides/auth/auth-smtp)

## Self-service signup (separate schema)

To let anyone create an account from `/login` (or `/signup`) and receive their own private workspace without modifying existing legacy tables in the `dealmind` schema:

1. In Supabase Authentication settings, keep the **Email** provider, **Allow new users to sign up**, and **Confirm email** enabled. Keep **Anonymous sign-ins** disabled.
2. In Authentication URL Configuration, allow both `<SITE_URL>/login` and `<SITE_URL>/reset-password` as redirect URLs.
3. Set backend environment variables:
   - `SUPABASE_DB_SCHEMA=dealmind_accounts` (any safe lowercase PostgreSQL identifier; leaves the legacy `dealmind` schema untouched)
   - `ALLOW_SELF_SIGNUP=true`
4. Run the Alembic migration against that separate schema from `backend/`:

   ```powershell
   $env:SUPABASE_DB_SCHEMA = 'dealmind_accounts'
   python -m alembic upgrade head
   ```

5. The frontend reads `GET /api/auth/config` (`{"self_signup": true|false}`) to show or hide the **Create account** flow. On a newly confirmed user's first authenticated API call, the backend atomically creates a fresh workspace and assigns that user `role = "owner"`. Any `workspace_id`, `role`, or `active` claims in `user_metadata` are ignored, and previously deactivated profiles remain blocked with `403`.

## Local tests

From `backend/` run `python -m pytest -q` for signed-token, CORS, and isolation checks. From the repository root run `python -m pytest scripts/tests -q` for the onboarding rerun checks using mocked Supabase Auth and temporary SQLite. To test the dashboard without a Supabase project, start the frontend and open `/demo`.
