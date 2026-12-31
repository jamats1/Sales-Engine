# Phase R2 — global search and command palette

**Date:** 2026-12-31
**Context:** Second UX slice after the 8-hub navigation shell. The blueprint calls
for global search / a command palette as part of the workflow-oriented redesign.
This slice adds Ctrl/Cmd+K navigation and brand-scoped workspace search without
new dependencies, schema changes, or outbound activity.

## What was added

### Authenticated search API

`GET /api/search?q=<term>` returns:

```json
{
  "query": "acme",
  "results": {
    "companies": [{ "id": "...", "title": "...", "subtitle": "...", "href": "/companies/..." }],
    "contacts": [],
    "opportunities": [],
    "threads": []
  }
}
```

- Requires an authenticated allowlisted session and active workspace; otherwise
  **401**.
- Queries shorter than 2 characters return empty groups; queries over 100
  characters return **400**.
- All results are scoped to the active brand:
  - **Companies** via `listBrandCompanies` text search (max 6); href to the
    company profile; subtitle country/industry or website.
  - **Contacts** filtered over the brand contact list (max 5); matched by name,
    email or company; href to the contact's company profile (or `/contacts` when
    no company).
  - **Opportunities** filtered over the 500 newest brand opportunities (max 5);
    matched by buyer company, readable stage, origin or next action; href to the
    opportunity workspace.
  - **Inbox threads** via `listThreads` text search (max 5); href to
    `/inbox/[thread]`; title/subtitle from subject and contact/company.
- Read-only: no provider calls, no writes and no audit rows.

### Command palette

`src/components/command-palette.tsx` is mounted in the app shell topbar:

- **Trigger:** "Search or jump to…" with Search icon and ⌘K / Ctrl K hints;
  compact icon-only button on narrow screens with an accessible label.
- **Open:** click or **Ctrl/Cmd+K** from anywhere in the authenticated shell.
- **Close:** Escape, backdrop click, close button, result navigation or any
  route change. Focus returns to the trigger; input is focused and selected on
  open; background scroll is locked.
- **Static pages:** filters the 8 hubs + 24 real pages instantly from the shared
  navigation model. Admin-only Business Management is hidden for non-admins.
  Channels (soon placeholder) is excluded. Ranking prioritises exact/title
  matches, then hub context/keywords; pages win ties over their hub. Empty query
  shows the 8 hub quick links.
- **Workspace records:** after a 200ms debounce for 2+ characters it requests
  `/api/search`, aborts stale requests, ignores out-of-date payloads, and shows
  group results for Companies, Contacts, Opportunities and Inbox threads.
  Loading, error and **Try again** states are present; malformed API payloads
  are rejected rather than partially rendered.
- **Keyboard:** ArrowUp/Down wrap across all visible results, Home/End jump,
  Enter opens the active result, mouse hover/click works, and active options
  scroll into view. Result items are real links, so middle-click/copy-link
  still work. Tab focus is trapped inside the dialog.
- **Accessibility:** `role=dialog`, `aria-modal`, labelled combobox input,
  `aria-activedescendant`, grouped listbox/options, live loading/empty states.

### Shared navigation model

`src/lib/navigation.ts` is client-safe and is now the single source of truth for:

- the 8 hub definitions (icons, descriptions, keywords, children, collapsed
  targets);
- page breadcrumb titles and longest-prefix active-hub resolution;
- the derived 24-page search index and 8 quick links;
- static page filtering/scoring and search-result normalisation/selection
  helpers.

`app-shell.tsx` imports this model, so sidebar and palette cannot drift when
routes change. `app/src/server/search.ts` holds the brand-scoped workspace
search service used by the API route.

## Verification

- `tsc --noEmit` and ESLint pass on all changed/new files.
- Backend full unit + integration suite in a temporary Vercel test-runner build:
  **74 files passed / 12 skipped; 598 tests passed / 55 live-Supabase tests
  skipped**, followed by a successful Next production build.
- New search integration tests cover company name/domain lookup, contacts by
  name/email/company, opportunities by buyer/stage/next action, threads by
  subject/contact/company, short/blank/unmatched queries, result caps and
  cross-brand isolation.
- Isolated Next 15.5.29 + temporary SQLite SSR harness: **350/350 assertions
  passed** (329 prior round-1/2/3 regressions + 21 new round-4 checks). New
  checks include topbar trigger markup/aria on multiple routes and roles, closed
  palette initial state, and the real `/api/search` contract: 401 unauthenticated,
  q<2 empty arrays, q>100 400, shape and group limits, brand-scoped results and
  hrefs.
- Scratch pure-logic suite over `src/lib/navigation.ts`: **40/40 passed**
  covering 8-hub/24-route parity, Channels exclusion, adminOnly filtering,
  title/path findability, ranking, active-nav/breadcrumb regressions, response
  normalisation and selection movement helpers.
- Production smoke after deployment verifies `/api/search` auth and real data,
  the topbar trigger on live pages, and all existing routes.

### Production hardening — paginated Supabase company filtering

The first authenticated production smoke of the search palette found that
`/api/search?q=AARD` returned no companies even though the Soley B2B brand has
**AARD Mining Equipment** and `/api/export/companies?q=AARD` returned it.

Root cause: `SupabaseRepository.listBrandCompanies` filtered the embedded
`companies` resource without an inner join. PostgREST therefore paginated
`brand_companies` first and applied the company filter only to the embedded
rows. A 1000-row export happened to cover the whole brand and found the match,
while a 6-row page (the global search limit) could return zero companies and
`total` still counted every brand company. The same defect affected the
existing Companies page text/country/industry filters.

Fix: use `companies!inner(*)` whenever the query filters the embedded
companies table. A direct PostgREST comparison confirmed old vs new behaviour
(AARD: old count 254 / no matches at limit 6; new count 1 / AARD returned;
country ZA: old count 254; new count 42).

Added `tests/integration/company-search.supabase.test.ts` — a read-only live
Supabase regression test covering small-page text search, cross-page filtering,
country/industry totals and unfiltered listing. It is skipped unless
`RUN_SUPABASE_TESTS=1`.

## Known limitations

- Browser automation remains blocked in this recovery sandbox. Ctrl/Cmd+K,
  opening/closing/focus-trap, debounce/abort timing, arrow/Enter/hover selection,
  retry and link navigation are typechecked, pure-tested, SSR-checked and
  API-verified but not clicked in a real browser; one human browser pass is
  recommended.
- Contacts are filtered over up to 1000 contacts and opportunities over up to
  500 newest opportunities; buyer-name resolution uses up to 1000 companies.
  This is not database full-text search at arbitrary scale.
- No recent-search history, result highlighting, saved searches or fuzzy
  typo-tolerant matching. Search covers pages, companies, contacts,
  opportunities and inbox threads (not campaigns, procurements, awards or
  documents yet).
- No Clerk/Chatwoot/worker/AI work in this slice; those remain blocked/deferred.
