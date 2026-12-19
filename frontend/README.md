# DealMind — frontend

React 19 + Vite 8 + Tailwind CSS v4 + React Router 7 + lucide-react. JavaScript (JSX), no UI kit.

## Scripts

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # production bundle in dist/
npm run preview   # serve dist/
npm run lint      # oxlint
```

## Environment

Copy `.env.example` to `.env`:

```bash
VITE_API_BASE_URL=http://localhost:8000
VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR-PUBLISHABLE-KEY
```

Live workspace routes require sign-in and the active profile returned by `GET /api/me`. The
public `/demo` route uses fictional data from `src/services/demo.js`, stored in `localStorage`.
See [account setup](../docs/AUTH.md).

## Structure

```
src/
  services/api.js        Supabase session integration, private API calls, response normalization
  services/demo.js       seed deals (Acme Technologies etc.) + local briefing/answer engine + demo store
  lib/format.js          INR formatting (en-IN), dates, relative time, tone helpers
  lib/useAsync.js        loading/success/error/reload helper (ignores stale responses)
  lib/useConnection.js   session and workspace context
  components/
    Shell.jsx            sidebar, topbar, global deal search (⌘K / Ctrl K / "/"), notifications, user menu, demo banner
    primitives.jsx       Badge, Avatar, Modal, Toasts, SectionCard, EmptyState, ErrorState, Skeletons, Spinner, Field
    Briefing.jsx         AI meeting briefing panel (idle / staged loading / success with citations / error)
    Timeline.jsx         interaction timeline + add-interaction composer + memory sync status + highlight-on-cite
    AskPanel.jsx         Ask DealMind chat with evidence chips, confidence, retry, suggested questions
    Cite.jsx             citation chip that jumps to an interaction
  pages/
    Dashboard.jsx  Deals.jsx  DealDetail.jsx  Intelligence.jsx  Settings.jsx  NotFound.jsx
```

## Behaviour notes

- **API layer**: components never build URLs. Every response is normalised in `api.js`, so the backend
  can use camelCase or snake_case (see `../docs/API_CONTRACT.md`).
- **Data access**: live and demo routes receive separate data providers. Live failures show an error and leave the private workspace route in place.
- **Error handling**: API-backed sections have loading, empty, error, and retry states. The private adapter shows readable error messages without displaying server response details.
- **Evidence**: briefing references and chat evidence are `CiteChip`s; clicking scrolls to and highlights
  the matching timeline item (when the backend returns matching `interactionId`s).
- **Routing**: `/login` and `/reset-password` handle authentication. `/`, `/deals`, `/deals/:id`, `/intelligence`, and `/settings` are private. The `/demo` route has sample versions of the workspace screens.
  `?search=` on `/deals` stays in sync with the search box.
- **Design tokens**: `src/index.css` (`@theme` colours + `.card`, `.btn*`, `.field`, `.chip`, `.eyebrow`, `.num`, animations).
  Fonts: Inter Variable + JetBrains Mono Variable (bundled via `@fontsource-variable`, no network fonts).

## Known gaps

See the root `README.md` → "Not implemented". In short: notifications, editing deals, resolving
objections, pagination, and attachments.
