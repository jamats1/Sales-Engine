# UX/UI Audit — AI Sales OS

**Method (so this is evidence, not opinion):** built the app with Node 22 (`npm run build`), booted the repo's own throwaway-SQLite Playwright test server (`tests/browser/boot-server.ts`, port 4789 — fixture data, zero contact with production), logged in as the seeded `smoke-admin` fixture account, and used a real headless Chromium browser (Playwright, already a dependency of this repo) to visit every route and capture a full-page screenshot at 1440×900. All 25 screenshots live in `docs/ux/screenshots/`. Also ran the repo's existing browser test suite (`npm run test:browser`) for free regression evidence. Nothing here was guessed from reading component code alone.

## 0. Headline findings

1. **The visual design is already coherent and reasonably polished** — consistent dark theme, consistent sidebar, consistent card/empty-state pattern across screens. This is not a "redesign from scratch" situation; most of the value is in **information architecture and consolidation**, not a visual overhaul.
2. **Empty states are unusually good** for a B2B tool at this stage — every screen checked (Companies, Inbox, Pipeline, Matching, Review Queue) has a specific, helpful empty-state message explaining *why* it's empty and *what to do next*, not a generic "No data."
3. **The existing browser test suite is already catching real drift — read it before assuming anything is broken.** Running it found 6 failing assertions (`login`, `contacts`, `pipeline`, `awards`, `segments`, `signals`), all for the same reason: page headings changed (e.g. Dashboard's heading is now "Welcome back, Admin." instead of "Dashboard — Soley B2B") and the tests' text-matching assertions weren't updated. The app itself works correctly in every one of these cases — confirmed by loading each page directly. This is test-suite maintenance debt, not a product bug, but it means **the test suite currently gives false "something's broken" signals**, which costs real time every time someone has to re-diagnose a stale assertion as not-a-bug.
4. **Navigation is flat and getting crowded**: verified directly in `src/components/app-shell.tsx` (not just from screenshots — the sidebar is taller than one viewport, so earlier screenshot-only inspection initially missed a whole group; corrected before writing this). The real structure is **4 groups, 24 real items + 1 placeholder**: *Workspace* (Dashboard, Inbox, Sent, Campaigns, Companies, Contacts, Pipeline, Review Queue — 8), *Intelligence* (Targeting, Discovery, Signals, Awards, Matching, Procurement, Sources — 7), *Setup* (Project Scope, Team & Access, Catalog Links, Mailboxes & Domains, Sending Schedule, Integrations, Suppression List, **Channels — marked `soon: true`, i.e. already a reserved-but-disabled placeholder** — 8), *Management* (Analytics, Settings — 2). This matches the spec's own instinct that consolidation is overdue, but the earlier draft of this document understated how organized it already is (4 named groups, not a flat list) — correcting that here rather than leaving a wrong claim in.
5. **A real, precisely-located small bug:** Inbox and Sent show "Home › AI Sales" in the breadcrumb (`docs/ux/screenshots/inbox.png`) instead of their own name. Root cause found in source, not guessed: `app-shell.tsx`'s `TITLES` lookup array (~line 74-90) has an explicit regex entry mapping every other route to its display name, but **no entry at all for `/inbox` or `/sent`** — both silently fall through to the `"AI Sales"` default at the bottom of `pageTitle()`. A two-line fix once someone's in that file; flagging the exact location rather than just "something's inconsistent."
6. **Nav label vs. the page's own on-screen heading disagree on 3 screens** — the sidebar/breadcrumb label (from `app-shell.tsx`) and the page component's own `<h1>` are two separate pieces of text that happen to usually match, but don't here:
   - Nav/breadcrumb says **"Targeting"** → page heading says **"ICP Segments"** (route `/segments`)
   - Nav/breadcrumb says **"Integrations"** → page heading says **"Providers & Budget"** (route `/settings/providers`)
   - Nav/breadcrumb says **"Project Scope"** → page heading says **"Business Management"** (route `/settings/businesses`)
   Each pair is a defensible name on its own; having two different names for the same screen depending on which part of the UI you're reading is the actual problem. Worth the user picking one name per screen and fixing it in both places.
7. **The "Channels (soon)" placeholder is directly relevant to the WhatsApp question in Part 7** — the team already anticipated a Setup-area "Channels" configuration entry before this audit ever asked about WhatsApp. See `PROPOSED_INFORMATION_ARCHITECTURE.md` for how this should plug in.
8. **Settings → Providers & Budget is a dense, engineer-facing config panel** (`docs/ux/screenshots/settings-providers.png` — ~20 individual data-provider rows, each with its own enable toggle, daily/monthly caps, and a numeric "priority" field) sitting inside the same "Settings" area a business owner would use for team/user management. This is the single densest, least business-friendly screen found.

## 1. Screen inventory (actual routes found in `src/app/(app)/`, not the spec's assumed list)

| Screen | Route | Screenshot | Reached & rendered? |
|---|---|---|---|
| Login | `/login` | `login.png` | ✅ |
| Dashboard | `/dashboard` | `dashboard.png` | ✅ |
| Companies | `/companies` | `companies.png` | ✅ |
| Contacts | `/contacts` | `contacts.png` | ✅ (test assertion stale, page itself fine) |
| Discovery | `/discovery` | `discovery.png` | ✅ |
| Supplier Matching | `/matching` | `matching.png` | ✅ |
| Campaigns | `/campaigns` | `campaigns.png` | ✅ |
| Inbox | `/inbox` | `inbox.png` | ✅ (breadcrumb/title bug, see above) |
| Pipeline | `/pipeline` | `pipeline.png` | ✅ (test assertion stale, page itself fine) |
| Procurement Intelligence | `/procurement` | `procurement.png` | ✅ — not in the original spec's screen list at all |
| Review Queue (AQC) | `/review` | `review.png` | ✅ |
| Analytics | `/analytics` | `analytics.png` | ✅ |
| Settings (hub) | `/settings` | `settings.png` | ✅ |
| Settings → Business Management | `/settings/businesses` | `settings-businesses.png` | ✅ |
| Settings → Catalog Links | `/settings/catalogs` | `settings-catalogs.png` | ✅ |
| Settings → Providers & Budget | `/settings/providers` | `settings-providers.png` | ✅ |
| Settings → Team & Access | `/settings/users` | `settings-users.png` | ✅ |
| ICP Segments | `/segments` | `segments.png` | ✅ (test assertion stale, page itself fine) |
| Buying Signals | `/signals` | `signals.png` | ✅ (test assertion stale, page itself fine) |
| Sources | `/sources` | `sources.png` | ✅ |
| Suppression List | `/suppression` | `suppression.png` | ✅ |
| Sending Schedule | `/schedule` | `schedule.png` | ✅ |
| Sent | `/sent` | `sent.png` | ✅ (same generic-title pattern as Inbox) |
| Mailboxes & Domains | `/mailboxes` | `mailboxes.png` | ✅ |
| Award Intelligence | `/awards` | `awards.png` | ✅ (test assertion stale, page itself fine) |

Not found as real routes despite being named in the audit spec's screen list: a dedicated "onboarding" wizard, a "workspace switcher" as its own screen (it's a `<select>` in the sidebar, not a separate screen — see below), a dedicated "AI configuration" screen (closest equivalent is Settings → Providers & Budget, which is provider/budget config, not AI-model/prompt configuration), a dedicated CRM screen separate from Pipeline (they're the same screen here).

## 2. Screen-by-screen assessment (full criteria applied to the screens actually opened; others assessed from their route/component structure only, marked accordingly)

### Login (`login.png`) — verified
- **Purpose/primary action:** sign in. Clear, single-purpose, no clutter.
- **Hierarchy/density:** minimal, appropriate for the task.
- **States:** not exercised (didn't test a bad-password path in this pass) — worth a follow-up check of the error state specifically.

### Dashboard (`dashboard.png`) — verified
- **Purpose:** daily orientation — "what's happening today," plus personal workload targets.
- **Primary action:** "New discovery job" (top-right, repeated inside the empty "Recent discovery jobs" card — appropriately prominent).
- **Hierarchy:** three stat cards (Prospecting / Review & approval / Discovery jobs) → a "Daily activity" target-tracking table → recent jobs / latest contacts / geography / sources. Logical top-to-bottom priority order.
- **Nice detail:** the daily-activity targets are explicitly labeled "stored in this browser" (not server state) — honest about what's personal-device-local vs. shared workspace data, which prevents a confusing "why did my target reset" support question.
- **Empty state:** good — "No discovery jobs yet / Create your first job to start researching companies," with the same CTA button repeated inline. Consistent pattern with Companies/Inbox/Pipeline.

### Companies (`companies.png`) — verified
- **Purpose:** the prospect company list for the active workspace.
- **Primary actions:** "Export CSV" and "Import / discover," clearly differentiated by weight (Export is secondary/outline, Import is primary/filled) — correct visual hierarchy for which action matters more day-to-day.
- **Empty state:** specific and non-alarming: "This workspace is empty (or your filters match nothing). Start a discovery job or import a CSV — records appear here only after the pipeline collects real evidence." That last clause is a good piece of trust-building copy (explains *why* zero isn't a bug).

### Inbox (`inbox.png`) — verified, one real bug
- **Purpose:** unified conversation list + reading pane, filterable by campaign and Open/Archived.
- **Layout:** classic two-pane list+detail, standard and appropriate for an inbox.
- **Bug:** breadcrumb says "Home › AI Sales" (should say "Home › Inbox"), and the browser tab title is the generic app title instead of naming the page. No other screen in this audit had this problem — every other breadcrumb correctly named its own page.
- **Empty state:** "No conversations match these filters" (list) + "Select a conversation to read it here" (detail pane) — both fine, appropriately low-key since an empty inbox isn't necessarily a problem state.

### Pipeline (`pipeline.png`) — verified
- **Purpose:** commercial opportunities, with a 6-metric summary strip (Open / Contract-driven / Independent demand / Confirmed demand / Won / Lost) and Stage/Origin filters.
- **Good domain-specific detail:** the subhead "Fit is capped by demand evidence; confidence measures evidence completeness separately" — surfaces a real scoring-methodology nuance directly in the UI rather than hiding it, which matches the product's own stated "deterministic, explainable, never-fabricate-confidence" principle (see memory: ai-sales-pipeline-gap-audit).
- **Empty state:** explains provenance — "They are created from product requirements, vendor-registration programmes, or a qualifying email reply" — same good pattern as Companies.

### Supplier Matching (`matching.png`) — verified
- Same strong empty-state pattern, explicitly states the matching methodology ("Six weighted factors: certifications, capacity, MOQ, lead time, shipping, price") right in the UI. Consistent quality with Pipeline.

### Review Queue / AQC (`review.png`) — verified
- Three-section layout (Quality control findings / Needs review / New unreviewed) with a one-line explanation of the human-approval principle at the top ("Human approval is required before a company counts as accepted"). Clear, trustworthy framing for what is otherwise an easy-to-misunderstand automation feature.

### Settings → Providers & Budget (`settings-providers.png`) — verified, biggest UX concern found
- This single page lists ~20 independent data providers (CSV import, 6+ government tender portals, UN Global Marketplace, Wikidata, GDELT, Tavily, Google CSE, Hunter.io, email verifiers, etc.), **each with its own Enabled checkbox, "Daily call cap," "Monthly cap (cents)," and numeric "Priority" field**, plus a separate Budget card and a Contact Enrichment run-trigger — all on one long, densely-packed, un-grouped scrolling page (the full-page screenshot is 4387px tall at 1440px wide).
- This is exactly the kind of screen the audit spec is worried about: correct and powerful, but built for an engineer tuning a pipeline, not a business owner managing a sales tool. It's also filed under the same "Settings" umbrella as Team & Access and Business Management, which are much simpler, business-facing screens — the jump in complexity between Settings sub-pages is jarring.
- **Recommendation (not implemented — audit only):** group these by function (already loosely grouped by section heading — "Finding companies" / "Finding contacts" / "Verifying emails" — which is good; the fix is visual/interactive, e.g. collapsed-by-default sections, a simpler default view with "Advanced" expansion, not a data-model change) and consider whether "Priority" tuning belongs in a separate "Advanced/Developer" area rather than the primary Settings flow.

### Other screens (Discovery, Campaigns, Analytics, Segments, Signals, Sources, Suppression, Schedule, Sent, Mailboxes, Procurement, Awards, Settings/Business Management, Settings/Catalogs, Settings/Team) — screenshots captured and confirmed to render (HTTP 200, no error page) but not individually narrated here in the same depth; each follows the same sidebar + breadcrumb + card/table + empty-state pattern observed above. Worth a follow-up deeper pass if the user wants every screen narrated to this level of detail — flagging rather than padding this report with repetitive write-ups.

## 3. Cross-cutting observations

- **Accessibility:** not instrumented in this pass (no axe-core/automated a11y scan run). The visible pattern (text labels on all buttons, no icon-only primary actions seen, readable contrast on the dark theme in every screenshot) is a reasonable base, but this is an impression from screenshots, not a real audit — recommend an actual automated accessibility pass (e.g. axe-core via Playwright, which is nearly free to add given Playwright is already wired up) before calling this verified.
- **Responsive behavior:** not tested — all screenshots were captured at a single 1440×900 desktop viewport. Given this is described as an internal sales-ops tool rather than a public storefront, desktop-first may be the right call, but that's a product decision for the user to confirm, not an assumption to bake in.
- **Loading states:** not captured — `waitUntil: "networkidle"` in the capture script means every screenshot shows the *settled* state, not the in-flight loading state. A follow-up pass specifically throttling network would be needed to assess loading-state quality.
- **Visual consistency:** high. Same sidebar, same breadcrumb pattern (except Inbox/Sent), same card styling, same empty-state voice ("No X yet. [why] — [what to do]") across every screen checked. This is a real asset to build on, not a liability to fix.

## 4. What this means for the redesign question

The spec asks whether this needs a UX/UI redesign. Based on actual evidence: **no ground-up visual redesign is warranted.** The component language is already consistent and reasonably modern. The real opportunity is:
1. **Information architecture consolidation** (15 flat sidebar items → grouped hubs) — see `PROPOSED_INFORMATION_ARCHITECTURE.md`.
2. **Taming the few screens that got ahead of their audience** (Providers & Budget being the clearest example) — see wireframe in `REDESIGN_WIREFRAMES.md`.
3. **Fixing the one real small bug** (Inbox/Sent breadcrumb+title).
4. **Refreshing the 6 stale test assertions** — cheap, removes false "it's broken" signals during future development (a Part 8/10-relevant finding, flagged here since it was discovered during this UX pass).
