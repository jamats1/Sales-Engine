# Phase R2 — 8-hub navigation shell and commercial Overview

**Date:** 2026-12-31
**Context:** First UX-redesign slice for the target architecture. The target
structure is eight workflow hubs — Overview, Prospects, Campaigns, Inbox, CRM,
Intelligence, Reports and Settings — instead of one long flat list of 24 routes.
This slice delivers the navigation consolidation and a commercial Overview
without removing or renaming any route. No backend, schema, email or outbound
behaviour changed.

## 8-hub navigation

`components/app-shell.tsx` now derives navigation from eight top-level hubs:

| Hub | Destination / children |
|---|---|
| Overview | `/dashboard` (direct) |
| Prospects | Companies, Contacts, Discovery, Targeting (`/segments`), Review Queue |
| Campaigns | Campaigns, Sending Schedule |
| Inbox | Inbox (unread badge), Sent |
| CRM | Pipeline, Supplier Matching |
| Intelligence | Procurement, Awards, Signals, Sources |
| Reports | `/analytics` (direct) |
| Settings | Business Management (admin only), Team & Access, Catalog Links, Mailboxes & Domains, Integrations, Suppression List, Channels (soon placeholder), Settings |

- All **24 pre-existing real routes** remain reachable; `Channels` stays a
  disabled `Soon` placeholder.
- Parent hubs expand/collapse with accessible buttons (`aria-expanded`,
  `aria-controls`, chevron). The hub containing the current route opens by
  default and auto-opens when navigation lands on one of its children.
  Longest-prefix matching handles nested routes such as `/pipeline/new`,
  `/companies/[id]`, `/settings/providers` and `/settings/businesses/[id]`.
- **Collapsed sidebar:** eight hub icon links (with tooltip labels and active
  highlight) replace the previous 24 flat icons. The Inbox unread badge stays
  visible. Expand/collapse state still persists in localStorage.
- **Mobile drawer:** renders the expanded hub tree with a close button and
  closes on navigation.
- Preserved: workspace switcher, user/theme popover, admin-only filtering,
  recovery banner, desktop layout and collapse persistence.
- Breadcrumb titles now show **Overview** for `/dashboard` and **Reports** for
  `/analytics`. The Reports page H1/subtitle were updated to match
  (“Email, revenue and AI usage reporting…”); its KPI and table behaviour is
  unchanged.

## Commercial Overview

`/dashboard` keeps every existing dashboard section and adds:

- an editor-only **New opportunity** CTA beside **New discovery job**;
- a **Commercial pulse** card with four linked KPIs:
  - **Open opportunities** — exact count, with won/lost counts in the hint;
  - **Closed-won revenue** — order totals per currency; shows “—” and “No orders
    recorded yet” rather than a misleading zero when no orders exist;
  - **Active campaigns** — active/total campaigns;
  - **Replies** — replies recorded in email stats;
- a **Recent opportunities** card with up to five newest opportunities: buyer,
  readable stage badge, estimated value/currency or “Not set”, next action and
  links to `/pipeline/[id]`. Editors get a **Create opportunity** CTA when
  empty; sales users get read-only guidance and no create links.

Data uses existing repository methods only:
`listOpportunities`, `listBrandCompanies`, `getEmailStats`,
`sumOrderValueByBrand`, `getDashboardStats`, `listContacts`.

**Exactness note:** open/won/lost counts are computed from the exact total plus
stage-filtered total counts, not from the 500-row recent window. The recent list
and buyer-name map use up to 500 newest opportunities and up to 1000 companies;
that is documented as a scale limitation rather than treated as exhaustive
beyond those windows.

## Implementation

- `src/components/app-shell.tsx` — hub model, active resolution, expanded and
  collapsed rendering, responsive drawer.
- `src/app/globals.css` — hub-child guide line, active hub highlight, collapsed
  icon centring.
- `src/app/(app)/dashboard/page.tsx` and
  `src/app/(app)/dashboard/commercial-overview.tsx` — commercial data and UI.
- `src/app/(app)/analytics/page.tsx` — heading/subtitle only.
- No server/repository/test changes were required by this slice.

## Verification

- `tsc --noEmit` and ESLint pass on all changed files; the CSS compiled cleanly
  under the recovery dev server.
- Isolated Next 15.5.29 + temporary SQLite SSR smoke: **329/329 assertions
  passed** — 172 round-1 + 77 round-2 regressions + 80 new round-3 checks.
  Coverage included:
  - exactly eight hubs; all 24 routes fetch with 200 and the correct active hub
    and child;
  - nested-route active resolution, admin/researcher role visibility, Channels
    disabled, unread badge;
  - Overview empty vs seeded data (opportunities, won orders, campaigns,
    replies), multi-currency revenue, recent-row limit/order, editor vs sales
    CTAs;
  - Reports heading/subtitle and breadcrumb.
- The SSR harness ran before the small exact-count aggregation refinement in
  `dashboard/page.tsx`; that refinement preserves the seeded fixture results and
  was covered by a final `tsc --noEmit` + ESLint + production build.
- Full unit/integration suite and production build are re-run in a temporary
  Vercel test-runner build for the final combined commit; production smoke
  follows deployment.

## Known limitations

- Real browser automation remains blocked in the recovery sandbox
  (`spawn EPERM` for Playwright/Next workers). Hub expand/collapse clicks,
  auto-open-on-navigation, collapsed persistence and mobile drawer opening were
  typechecked and SSR-verified in their initial state, but not clicked in a
  browser; one human browser pass is still worthwhile.
- This is the navigation/Overview slice, not the complete redesign: dedicated
  hub landing pages, global search/command palette, unified table/filter
  components and other page-level redesigns remain.
- Recent opportunities list and company-name lookup are bounded (500 / 1000);
  counts are exact.
- No VPS/worker/Chatwoot/Clerk/AI work is in this slice; those remain blocked or
  deferred.
