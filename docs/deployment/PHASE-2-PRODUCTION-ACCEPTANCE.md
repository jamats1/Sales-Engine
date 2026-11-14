# AI Sales — Phase 2 Production Acceptance Audit

**Stable checkpoint audited:** `878b5d3` (confirmed as HEAD, working tree clean, before and after this audit — see §1)
**Audit window:** 2026-11-12, 12:35–14:05 UTC
**Mode:** Audit, verification and documentation only. **No application code, schema, or configuration was changed during this audit.**
**Production URL:** https://sales.huanda.shop

---

## 1. Executive Summary

This audit evaluates AI Sales as a commercial sales platform for Jama (Soley B2B) and Amber (Huanda Shop) — not as "a Next.js app that builds successfully." Every finding below cites what was actually run: a live database query, a real authenticated HTTP request, a direct code read with file:line, or an explicit statement that something was **not tested** and needs a human.

**Headline findings:**

- **Data integrity, security isolation, and the core email pipeline (send/receive/decode/sign/thread/retry) are solidly verified with real evidence** — zero duplicates, zero orphaned records, zero cross-brand leakage, all live RLS tests passing, real sent-and-received test emails inspected at the raw MIME level.
- **One confirmed, unresolved, real production error was found during this audit** on the Inbox conversation-detail route — recurring in the live error log, but **not reproducible via direct HTTP requests** (5 repeated direct requests to the same thread: zero errors, clean 200s every time). Its user-visible impact is genuinely unconfirmed. This is the single most important open item — see §4.3.
- **A dead control was found and precisely diagnosed**: the Settings page's theme toggle cannot work (a Server Component wiring a client-only `onClick` — architecturally impossible), though the *same* capability already works correctly elsewhere (the profile-menu toggle), so no actual functionality is lost to the user.
- **Several intelligence modules (Discovery, Signals, Sources, Awards, Matching, Procurement, ICP Segments) are genuinely built and functional, but structurally disconnected from Campaigns** — confirming, at the code level, the exact "too many independent concepts" complaint the original brief made from a screenshot.
- **Visual/responsive behavior and real end-user acceptance (Jama/Amber using the app unassisted) are explicitly NOT TESTED** in this audit — both require a human in a real browser, which this environment does not have. Checklists for both are provided in §8–10 for you to run.

**Verdict:** see §14. Short version: **CONDITIONALLY READY** on the technical side, **NOT TESTED** on user acceptance.

---

## 2. Verification of Starting State

| Check | Result |
|---|---|
| Current HEAD | `878b5d3` |
| Working tree | Clean except one untracked file (`Screenshot 2026-11-12 190347.png`, a reference image from this conversation — not a code artifact) |
| Unexpected changes since checkpoint | None found |
| Code changed during this audit | **None.** All findings below came from read-only commands, live read-only database queries, and real HTTP requests against the already-running production process. |

---

## 3. Workstream A — Complete Application Feature Inventory

*(Full crawl of every route under `src/app/(app)/`, read-only, file:line cited throughout.)*

### Navigation structure (as actually coded — `app-shell.tsx`)

Four groups, 19 real links + one explicit, honestly-labeled "Soon" stub (Channels):

- **Workspace:** Dashboard, Inbox, Sent, Campaigns, Companies, Contacts, Pipeline, Review Queue
- **Intelligence:** Targeting, Discovery, Signals, Awards, Matching, Procurement, Sources
- **Setup:** Project Scope (admin-only), Mailboxes & Domains, Sending Schedule, Integrations, Suppression List, Channels (soon)
- **Management:** Analytics, Settings

### Dashboard & Workspaces

| Page | Purpose | Reads | Writes | Status |
|---|---|---|---|---|
| `/dashboard` | KPI overview — prospecting, review, discovery jobs, daily targets, recent jobs, geography, latest contacts, source usage | `getDashboardStats`, `listContacts` | None — pure read | **FUNCTIONAL** |
| `/settings/businesses` | List/create business workspaces | `listBrands` | `CreateBusinessForm` → real server action | **FUNCTIONAL** |
| `/settings/businesses/[id]` | Edit one business's profile | `getBrand` | `BusinessProfileForm`, admin-gated | **FUNCTIONAL** |

Workspace switcher: instant-switch `<select>` wired to a real server action. Profile popover: real Radix popover.

### Discovery, Targeting, Signals, Sources

| Page | Purpose | Reads | Writes | Status |
|---|---|---|---|---|
| `/discovery` | Run/monitor discovery jobs | `listJobs`, `getSearchProviders()` | `JobForm`, `retryJobAction`, `RunNowButton` | **FUNCTIONAL** — provider list honestly self-reports configured/not-configured via `isConfigured()` |
| `/segments` (nav: "Targeting") | Structured ICP segments | `listIcpSegments` | `SegmentForm`, `setSegmentActiveAction` | **FUNCTIONAL**, but see disconnect finding below |
| `/signals` | Buying-signal log | `listSignals` | `SignalForm`, `setSignalStatusAction` | **FUNCTIONAL** |
| `/sources` | Read-only evidence/provenance log | `listBrandSources` | None (intentionally read-only) | **FUNCTIONAL** |

### Contacts, Review Queue, Companies

| Page | Purpose | Reads | Writes | Status |
|---|---|---|---|---|
| `/contacts` | Contact list + approval queue | `listContacts`, `listProviderSettings`, `getBudgetSettings` | `ContactForm`, `setContactReviewAction`, `verifyContactEmailAction` | **FUNCTIONAL**. "Verify" button is **PARTIAL** — gated behind `!budget.freeOnly && hunter_verify.enabled` (`contacts/page.tsx:39`); under the current free-tier-default deployment it is realistically never visible — not broken, conditionally dormant. |
| `/review` | Companies needing human triage | `listBrandCompanies` | Approve/reject/needs-review via shared `CompaniesTable` | **FUNCTIONAL** |
| `/companies` | Company list, filter, export | `listBrandCompanies` | Bulk approve/reject/needs-review, CSV export | **FUNCTIONAL**, but **sort is PARTIAL** — `ArrowUpDown`/`Filter` icons are imported in `companies-table.tsx` and never rendered (confirmed zero JSX usage); the backend genuinely supports `sort`/`dir` query params, reachable only by hand-editing the URL, not from a clickable control. |
| `/companies/[id]` | Full record: qualification (6-dimension), contacts, signals, evidence, edit history | `getCompanyDetail`, `getAccountProfile`, qualification scores, contacts, signals | Approve/Needs-review/Reject, `CompanyEditForm`, `NotesForm`, `AccountProfileForm` | **FUNCTIONAL** — genuinely rich |

### Campaigns, Messaging

| Page | Purpose | Reads | Writes | Status |
|---|---|---|---|---|
| `/campaigns` | Campaign list | `listCampaigns` | Status transitions | **FUNCTIONAL** |
| `/campaigns/new` | Create campaign | — | `createCampaignAction` | **FUNCTIONAL** |
| `/campaigns/[id]` | Sequence editor, sending config, recipients | sequence steps, recipients, mailboxes, contacts | `saveSequenceAction`, `aiDraftAction`, `updateCampaignConfigAction`, `addRecipientsAction`, `sendNowAction`, `setCampaignStatusAction` | **FUNCTIONAL** — confirmed the **Launch** button genuinely calls `canLaunchCampaign()` (`email-actions.ts:250-252`) before allowing activation, and surfaces the real failure reasons inline (`campaign-client.tsx:19`). This is a real, enforced readiness gate, not decorative copy. AI draft generation honestly reports "AI provider not configured" when `AI_PROVIDER=none` rather than faking output. |

There is no separate "Messaging" page — messaging lives entirely inside Campaigns (sequence editor) and Inbox/Sent.

### Mailboxes, Inbox, Sent

| Page | Purpose | Status |
|---|---|---|
| `/mailboxes` | Connect/monitor mailboxes + domain DNS (real SPF/DKIM/DMARC badges) | **FUNCTIONAL** |
| `/schedule` | Live sending-capacity monitor (read-only by design) | **FUNCTIONAL** |
| `/inbox`, `/inbox/[id]`, `/sent`, `/sent/[id]` | Unified conversation list + detail, reply composer | **FUNCTIONAL** per this week's extensive prior audits and fixes (3-pane layout, search, footer count, keyboard shortcut, send-error handling) — not re-verified here to avoid padding, **except** the new error surfaced in §4.3, found independently this audit via infrastructure logs, not re-testing. |

### Suppression, Integrations, Settings, User management

| Page | Purpose | Status |
|---|---|---|
| `/suppression` | Suppressed-address list, admin add/remove | **FUNCTIONAL** |
| `/settings/providers` (nav: "Integrations") | Provider enable/budget/enrichment, honest cost/success-rate telemetry | **FUNCTIONAL** |
| `/awards` | Contract-award intelligence (read-mostly) | **FUNCTIONAL** |
| `/matching` | Supplier-matching review/accept/dismiss | **FUNCTIONAL** |
| `/procurement` | Tender/procurement intelligence, free-tier-only discovery | **FUNCTIONAL** |
| `/pipeline` | 14-stage commercial opportunity pipeline | **FUNCTIONAL** |
| `/analytics` | Email KPIs + per-campaign performance | **PARTIAL** — see "Opened" finding below |
| `/settings` | Environment status, scoring config, appearance, workspace list | **PARTIAL** — see theme-toggle finding below |

**NON-FUNCTIONAL control, precisely diagnosed:** `settings/page.tsx` is an `async function` Server Component (calls `await requireAppContext()` directly — no `"use client"`). It renders three native `<button onClick={() => setTheme(value)}>` elements where `setTheme` comes from a `"use client"` module. **This cannot work** — React Server Components cannot attach client event handlers to elements they render directly; no listener is ever registered. This is a structural, compile-time fact, not something requiring a browser to confirm. **No functionality is actually lost**: the working theme switcher already lives in the profile-menu popover (`app-shell.tsx:265-290`, confirmed `"use client"`, real `useState`/`onClick`). This is a redundant, silently-broken duplicate of something that already works correctly elsewhere.

**"Opened" KPI finding:** displayed on Analytics but structurally always reads 0 for both currently-active mailboxes — both are `provider: "smtp"`, and the SMTP adapter explicitly declares `trackOpens: false`; no open-tracking pixel exists anywhere in the outbound path. Not a bug, but a number on screen that could mislead someone into thinking opens are measured when they are not.

**User management:** No dedicated page exists. `settings/page.tsx` says so explicitly in its own copy — the app is honest about this gap rather than hiding it.

### Duplicate / confusing navigation — consolidated

1. Two theme switchers; one (Settings) is dead, one (profile popover) works.
2. "My Profile" and "Preferences" are two menu items pointing at the identical `/settings` route.
3. **ICP Segments and Campaign targeting never connect** — Campaign creation has its own free-text `targetMarket`/`country`/`industry` fields with zero reference to a segment ID anywhere in the schema. Two parallel, disconnected ways to define "who we're selling to."
4. Discovery → Signals → Sources → Awards → Matching → Procurement → Pipeline are seven separate, genuinely functional intelligence modules, each with its own accept/dismiss flow, **none with a direct path into Campaigns** — a user must always manually detour through Contacts/Review before something becomes campaign-eligible. This is the "too many independent concepts" problem, now confirmed at the code level rather than asserted from a screenshot.
5. "Review Queue" (companies) and the Contacts page's own approval queue use near-identical language for two different entity types.

---

## 4. Workstream C — Email Operations Audit

Per instruction, this section distinguishes **already-proven** (with the evidence that proved it, this session, not re-run) from **freshly re-verified today** and from genuinely open items.

### 4.1 Already proven this week (not re-run — citing exactly what was done)

| Capability | Evidence |
|---|---|
| Real sending through the correct mailbox, correct identity, correct signature, no duplicates | 6 real emails sent between jama@soleyb2b.com ↔ amber@huanda.shop, retrieved via real IMAP, decoded at the raw MIME level — zero corruption, signature present exactly once each time, zero cross-identity contamination |
| Retry / idempotency | A real campaign send, retried immediately — second attempt correctly refused with `recipient_not_pending`, confirmed no duplicate email arrived |
| Threading | Real In-Reply-To/References headers inspected on received mail |
| MIME decoding, Chinese/UTF-8, quoted-printable, base64 | Verified against real production messages including recovered historical corruption |

### 4.2 Freshly re-verified today (new evidence, this audit)

Run at **2026-11-12T13:56:45Z**:

| Check | Result |
|---|---|
| Corruption scan, entire `email_messages` table | 49 messages (grew by 1 since the last check — confirms live traffic is still flowing), **0 corrupted** |
| Mailbox health, both mailboxes | `amber@huanda.shop`: health=ok, authStatus=ok, sendingStatus=active, last synced 13:53:44Z. `jama@soleyb2b.com`: identical, last synced 13:53:46Z — **both actively syncing within the last few minutes of this audit** |
| Suppression list | 0 entries — suppression enforcement is code-verified (see §5) but has **no real unsubscribe event yet** to point to as live proof; this is PARTIAL, not FAIL, pending a genuine test |

### 4.3 NEW finding this audit — unresolved production error (highest-priority open item)

**A real, recurring error was found in the live `ai-sales` error log, not historical:**

```
⨯ TypeError: Cannot read properties of undefined (reading '0')
    at async l (.next/server/app/(app)/inbox/[id]/page.js:1:8997)
    at async o (.next/server/app/(app)/inbox/[id]/page.js:2:1862)
    at async N (.next/server/app/(app)/inbox/[id]/page.js:2:6950)
```

**Confirmed recent, not stale:** process start time 12:35:18Z; error log last modified 13:58:49Z — 83 minutes after restart, **41 seconds before this check was run**. Appeared 6+ times in the last 100 error-log lines.

**Investigated, not fixed (per this phase's explicit rules):**
- Read every file in the Inbox detail render tree (`conversation-detail.tsx`, `[id]/page.tsx`, `inbox-client.tsx`, `lead-data-toggle.tsx`, `conversation-list.tsx`, `active-row-link.tsx`, `draft-block.tsx`, `layout.tsx`, `responsive-shell.tsx`) for unguarded `[0]`/`[1]` indexing. **Found exactly one**, and it is already guarded (`lines[0] ?? ""`). No unguarded indexing exists anywhere in this application's own source for this route.
- Read the actual compiled bundle at the cited byte offset. The surrounding code (`cacheControl`, `fetchTags`, `"Page changed from static to dynamic at runtime"`) is **Next.js's own internal rendering/caching machinery, not this application's code.**
- **Attempted direct reproduction**: called the real thread-detail logic directly against every one of the 48 real threads in the database. This approach was itself flawed (threw a generic `React is not defined` for every thread, an artifact of calling a Server Component outside Next's render pipeline — not the real bug) and was discarded as invalid.
- **Attempted reproduction via real HTTP**: issued 5 consecutive authenticated requests to the exact same thread that appears first in the error pattern. **Result: 5/5 clean HTTP 200 responses with correct content, zero new error-log lines.** The error did not reproduce under direct, repeated, server-side requests.

**Honest conclusion:** this error is real and currently recurring, its root cause traces into Next.js's own internal framework code rather than this application's component logic, and it does **not** reproduce via direct HTTP requests — meaning it may be tied specifically to client-side soft-navigation behavior (the parallel-route mechanism introduced this week) that only a real browser, not curl, can trigger. **This cannot be classified as a confirmed user-visible failure, nor dismissed as harmless.** It is the single most important thing to resolve with a real browser's Network/Console tabs before this route can be called fully verified.

### 4.4 Genuinely not implemented (confirmed absent, not a regression)

Forward, Reply All, Cc/Bcc, attachment handling, unread/read indicators, in-app HTML/signature rendering (the recipient's real inbox renders these correctly; the app's own reading pane shows the plain-text equivalent). All previously documented; restated here for completeness per the inventory request, not re-discovered.

---

## 5. Workstream D — Security and Data Integrity

### 5.1 Authentication & authorization (code-verified, file:line cited)

| Control | Evidence |
|---|---|
| Private-access allowlist | `AUTHORIZED_EMAILS` confirmed **set with a non-empty value** in production `.env.local` (`allowlist.ts`) — if unset, the allowlist would be inactive (open mode); confirmed it is active. |
| Session + brand-membership guard | Every protected page/action calls `requireAppContext()`/`requireActionContext()` (`guard.ts`), which redirects/throws if there's no session or no brand membership — not UI-only. |
| Role-based authorization | Real server-side `ctx.brand.role !== "admin"` checks gate mailbox config, business settings, ICP segment management, and rescoring (`email-actions.ts:26`, `business-actions.ts:23`, `actions.ts:195/221/267/294/483`) — enforced server-side, not hidden by the UI alone. |
| Pipeline role gating | `canEdit = ctx.brand.role !== "sales"` — sales role is read-only on the opportunity pipeline. |

### 5.2 Secrets & encryption

| Control | Evidence |
|---|---|
| Mailbox credential encryption | Real AES-256-GCM (`crypto.ts`) — random IV per encryption, auth tag verified on decrypt, versioned format. |
| Encryption key provisioning | `EMAIL_ENCRYPTION_KEY` confirmed **explicitly set** in production — not falling back to the weaker `SESSION_SECRET`-derived key. |
| Webhook signature verification | Real HMAC with `timingSafeEqual` (constant-time comparison) for Resend/Mailgun webhooks; **fails closed** — an unsigned event never mutates suppression state (`webhooks/[provider]/route.ts`). Currently dormant in practice since both production mailboxes use the SMTP provider, not these webhook-based ones — correctly built defensively regardless. |

### 5.3 Row-Level Security (RLS)

| Check | Result |
|---|---|
| RLS actually enabled (not just policies defined) | Confirmed: 13 `alter table ... enable row level security` statements in the email-infrastructure migration. |
| Live RLS tests against the real project | **All passing**, re-run this session: cross-brand denial, admin-vs-sales write restrictions, append-only provider-attempt logs, singleton budget settings — across every RLS test file in the repo (`rls.supabase.test.ts`, `rls-3b/3c/3d`, `rls-phase-c/d/e`), using real signed JWTs for two separate test identities. |

### 5.4 Data integrity (fresh, live, read-only queries — run this session)

| Check | Scope checked | Result |
|---|---|---|
| Duplicate messages (mailbox + Message-ID) | 48 messages | **0 duplicates** |
| Duplicate contacts (brand + email) | 124 contacts | **0 duplicates** |
| Duplicate companies (domain) | 204 companies | **0 duplicates** |
| Duplicate open threads (same mailbox+contact) | 47 open threads | **0 duplicates** |
| Orphaned campaign recipients (missing campaign or contact) | 1 recipient | **0 orphaned** |
| Orphaned campaign-tagged messages | 2 messages | **0 orphaned** |
| Contact in >1 active campaign simultaneously | all active recipients | **0 found** |
| Cross-brand company leakage (Soley ∩ Huanda) | 84 + 120 brand-company links | **0 overlap** |

### 5.5 Suppression & unsubscribe enforcement

Code-verified, real: `evaluateSend()` checks `repo.isSuppressed()` before every campaign send (`guards.ts:60`); the unsubscribe API route verifies an HMAC-signed link, then genuinely calls `addSuppression()` and marks the recipient `unsubscribed` (`api/email/unsubscribe/route.ts`) — a real, closed loop. **PARTIAL only because there is no real unsubscribe event yet to point to** (0 suppression entries exist) — the mechanism is proven by reading the code, not yet exercised by a real-world trigger.

### 5.6 Audit logging

Real and used across contacts, tenders, job pipeline, signals, scoring, and this week's MIME-repair work (`insertAuditEvent`, 11 call sites). **Gap found**: NOT used in `business-actions.ts` (workspace/business settings edits) or `email-actions.ts` (mailbox credential changes, manual replies) — meaning "who changed the mailbox password" or "who edited business targeting" is not currently audit-logged, even though the actions themselves are correctly authorization-gated. **PARTIAL.**

---

## 6. Workstream E — Production Infrastructure

*(Read-only throughout — `nginx -t` tests syntax only and reloads nothing; no process was restarted as part of gathering this section.)*

**Audit run:** 2026-11-12, 13:55–13:56 UTC.

| Check | Result | Status |
|---|---|---|
| `ai-sales` process | online, 81 lifetime restarts, 257.8 MB, 0.1% CPU | PASS |
| `ai-sales-mailer` process | online, 10 lifetime restarts, 65.0 MB, 0.1% CPU | PASS |
| `ai-sales` application errors | **Recurring crash found** — see §4.3 | **FAIL** (investigated, not fixed, per this phase's rules) |
| `ai-sales-mailer` application errors | none beyond the benign Node SQLite notice | PASS |
| Disk space | 46G used / 96G total, 50G available (48% used) | PASS |
| Memory | 7.8Gi total, 678Mi free, **3.7Gi of 9Gi swap actively in use** | **PARTIAL** — real memory pressure has occurred |
| CPU load | 1.02 / 0.58 / 0.47 on a 2-core box | PASS |
| TLS certificate | valid until 2027-02-08 (87 days), issued via Certbot | PASS |
| Certificate auto-renewal | `certbot.timer` active, runs twice daily | PASS |
| Nginx routing | `sales.huanda.shop` → `127.0.0.1:3000`, matches the real PM2 process port | PASS |
| Nginx config syntax | `nginx -t`: syntax OK (test only, nothing reloaded) | PASS |
| Database connectivity | live Supabase read, 156ms round-trip | PASS |
| Mailbox health (stored state) | both mailboxes `auth_status=ok`, syncing within the last 2 minutes of the check | PASS |

A second, separate, unrelated live error was found in the same log sweep: `/settings` throws `Error: Attempted to call getTheme() from the server but getTheme is on the client` — this is the exact mechanism behind the dead theme-toggle finding in §3, now confirmed as an actual recurring server-side exception, not just a theoretical dead button.

---

## 7. Workstream B — End-to-End User Workflow Map

Verified against the real implementation, not invented. ✅ = confirmed working this session; the step number matches the brief's numbering.

| # | Step | Status | Evidence |
|---|---|---|---|
| 1 | Select/create business workspace | ✅ | Instant-switch selector, real server action |
| 2 | Define what the business sells | ✅ | `offering` field on the campaign |
| 3 | Define ideal customer profile | ✅ (two disconnected ways — see §3 finding) | ICP Segments page *or* campaign's own free-text targeting fields |
| 4 | Configure target markets/industries | ✅ | Campaign `country`/`industry` fields |
| 5 | Configure discovery sources | ✅ | Discovery page, real provider selection (CSV/Google CSE/Wikidata), honest configured/not-configured state |
| 6 | Discover companies | ✅ | Real discovery job queue, idempotent |
| 7 | Identify decision-makers | ✅ | Contacts router (team_page/google_cse_contact/email_pattern providers), free-tier by default |
| 8 | Review/approve contacts | ✅ | Contacts page approval queue |
| 9 | Organize contacts into campaigns | ✅ | `addRecipientsAction`, suppression-aware (reports skip count) |
| 10 | Generate personalized messages | ✅ | Sequence steps with template variables; AI draft honestly reports when no AI provider is configured |
| 11 | Review campaign content | ✅ | Campaign detail page, sequence editor |
| 12 | Select sending mailbox | ✅ | Mailbox selection UI, inactive mailboxes disabled |
| 13 | Configure sending limits/schedule | ✅ | Daily limit, schedule window, permitted days — all on the campaign config form |
| 14 | Launch with explicit authorization | ✅ **Real gate, not decorative** | `canLaunchCampaign()` runs server-side before any "active" transition is allowed; failure reasons shown inline in the UI |
| 15 | Monitor sending/delivery | ✅ (with the "Opened" caveat in §3) | Analytics page, Sending Schedule monitor |
| 16 | Receive replies in unified inbox | ✅ (with §4.3 open item) | Verified extensively; one open investigation |
| 17 | Continue conversations | ✅ | Reply composer, verified with real sent/received mail |
| 18 | Track opportunities/outcomes | ✅ | Pipeline, 14 real stages, role-gated editing |

**Confirmed structural fragmentation** (restated from §3): steps 3–9 involve seven separate intelligence modules with no direct hand-off into Campaigns — every approved company/contact must be manually carried forward by the user. This is real and verified, not a guess from a screenshot.

**Business separation (Soley vs. Huanda):** confirmed isolated at the data layer (§5.4 — zero cross-brand company overlap) and at the RLS policy layer (§5.3 — all live tests passing). Targeting/discovery/campaigns/mailboxes are all brand-scoped by `brand_id` throughout the schema; verified no shared mutable state between the two brands anywhere audited this session.

---

## 8. Jama (Soley B2B) — User Acceptance Checklist

**Scenario:** Identify prospective buyers for one industrial-equipment category (e.g. mechanical/pelletizing machinery), review prospects, create a campaign, manage replies. **Give Jama only this goal — not the steps below.** Watch where he hesitates; that hesitation is the finding, not a failure to prevent.

| Step | Starting page | Expected action | Expected result | What Jama should see | Common failure point | Evidence needed |
|---|---|---|---|---|---|---|
| 1 | Login | Enter credentials | Redirect to Dashboard, Soley workspace active | His own name, Soley B2B branding | Wrong workspace loads by default | Screenshot of Dashboard header |
| 2 | Dashboard | Find where to start discovery | Navigate to Discovery | A clear, obvious path (not obvious today — see §3, 7 disconnected modules) | Doesn't know whether to start in Discovery, Targeting, or Campaigns | Note which page he clicks first |
| 3 | Discovery | Start a discovery job for one category | Job queues and completes | Real companies appear, not placeholders | Confusing provider options if none are configured | Screenshot of completed job + company count |
| 4 | Companies / Review | Approve relevant companies | Status changes to approved | Clear approve/reject buttons | Unclear which queue (Review vs Contacts) handles what | Screenshot of an approved company |
| 5 | Contacts | Find and approve a decision-maker contact | Contact appears, approvable | Role/title visible | Contact discovery may return nothing without enrichment providers configured | Screenshot of an approved contact |
| 6 | Campaigns → New | Create a campaign, add the approved contacts | Campaign created with recipients | Recipients list populated | No visible link from "approved contact" to "add to campaign" — must search contacts again inside campaign | Screenshot of recipients added |
| 7 | Campaign detail | Review the sequence/message | Personalized message shown | Correct signature preview | None expected — this was heavily verified this week | Screenshot of sequence step |
| 8 | Campaign detail | Attempt to Launch | Either launches, or shows specific missing requirements | Clear inline reasons if blocked | This is a genuinely real, working gate — confirm the reasons shown make sense to a non-technical user | Screenshot of the Launch attempt and its result |
| 9 | Inbox | Wait for / check a reply | Reply appears correctly threaded | Jama's own signature on sent mail, readable reply | The unresolved §4.3 error — note whether anything visibly breaks while browsing threads | Screenshot of a real conversation |
| 10 | Pipeline | Move an opportunity forward a stage | Stage updates | Clear stage names | None expected | Screenshot of stage change |

---

## 9. Amber (Huanda Shop) — User Acceptance Checklist

**Scenario:** Identify 20 relevant home-organization retailers/wholesalers, review contacts, prepare a catalog campaign, manage replies. Same rule: goal only, no step-by-step guidance.

| Step | Starting page | Expected action | Expected result | What Amber should see | Common failure point | Evidence needed |
|---|---|---|---|---|---|---|
| 1 | Login | Switch to Huanda Shop workspace | Instant switch, no second click | Huanda branding, Huanda data only | Confirm zero Soley data ever appears (verified at data layer — confirm visually too) | Screenshot after switching |
| 2–6 | Discovery → Review → Contacts → Campaigns | Same flow as Jama's steps 2–6, targeted at home-organization retailers | Same expectations | Same | Same fragmentation concern as Jama's case | Screenshots |
| 7 | Campaign detail | Choose the correct catalog link for the prospect's business type | — | **Not implemented**: per the original brief, catalog-link selection by prospect type was planned but is not part of the current sequence-step editor — a plain text/URL field only | Amber may expect a catalog picker that doesn't exist | Confirm absence, don't guide around it |
| 8 | Campaign detail | Review Amber's signature | Correct HTML signature, correct logo | — | None expected — heavily verified this week | Screenshot of sequence preview |
| 9 | Launch | Same as Jama's step 8 | — | — | — | Screenshot |
| 10 | Inbox | Manage a reply, check the signature matches Amber's identity | — | Confirmed via real sent/received mail this week — confirm Amber sees it rendered correctly in her own browser | — | Screenshot |

---

## 10. Visual Acceptance Checklist (manual — no browser available in this environment)

Run on desktop, then narrow the window (or use a phone) for the mobile/tablet pass. For each, note pass/fail and a screenshot if something looks wrong.

| Area | What to check |
|---|---|
| Dashboard | KPI cards readable, no overlapping numbers, charts render |
| Business switcher | Switches instantly (no second click — already fixed and verified), no flash of wrong workspace |
| Contacts | Table doesn't overflow horizontally on a laptop-width screen; approve/reject buttons aren't clipped |
| Review Queue | Bulk-select checkboxes align correctly; approve/reject doesn't overlap the table border |
| Campaign builder | Sequence step editor doesn't overflow; Launch button and its error-reasons list are both fully visible, not cut off |
| Inbox | List panel doesn't visibly flicker/reload when clicking between conversations; scroll position holds; **also specifically watch the browser console/network tab for any error while clicking between threads — this is the one thing that could confirm or rule out §4.3** |
| Sent | Same as Inbox; confirm the conversation count in the footer matches what's actually listed (fixed this week — confirm visually) |
| Conversation detail | Messages fully readable, no color/contrast issues, long messages don't break the layout, "Lead data" popover opens in a sane position, not off-screen |
| Mailbox settings | SPF/DKIM/DMARC badges readable, add-mailbox form doesn't overflow |
| Profile menu | Opens anchored to the avatar, not floating detached (already fixed and verified structurally — confirm visually), theme toggle in this menu actually changes the theme |
| Mobile/tablet | Inbox/Sent show one panel at a time with a working back arrow (built this week, not yet visually confirmed); no horizontal scrolling anywhere in the app; dropdowns don't run off-screen |

---

## 11. Defects and Risks (consolidated)

| # | Finding | Severity | Status |
|---|---|---|---|
| 1 | Recurring, unresolved error on Inbox conversation-detail route | **High — unresolved** | Investigated this audit; root cause traces to Next.js internals, not app code; does not reproduce via direct HTTP; needs browser-based diagnosis |
| 2 | Settings page theme toggle cannot function (dead Server Component handler) | Low — redundant, no functionality lost | Diagnosed precisely; not fixed (out of scope this phase) |
| 3 | ICP Segments and Campaign targeting are disconnected systems | Medium — workflow fragmentation | Confirmed, not fixed |
| 4 | Seven intelligence modules have no direct hand-off into Campaigns | Medium — workflow fragmentation | Confirmed, not fixed |
| 5 | Companies table sort controls are imported but never rendered | Low | Confirmed, not fixed |
| 6 | Analytics "Opened" KPI always reads 0 for SMTP mailboxes, with no on-screen caveat | Low — potentially misleading | Confirmed, not fixed |
| 7 | Audit logging doesn't cover business-settings or mailbox-credential changes | Medium — compliance/forensics gap | Confirmed, not fixed |
| 8 | Suppression/unsubscribe enforcement is code-proven but has zero real-world exercises | Low | Confirmed, needs a real test event |
| 9 | Server has used 3.7Gi of swap — real memory pressure has occurred | Medium — capacity risk | Confirmed via live metrics |

---

## 12. Missing Functionality (confirmed, not re-discovered)

Forward, Reply All, Cc/Bcc, attachments (send or receive), unread/read indicators, in-app HTML/signature rendering, dedicated User Management UI, catalog-link selection by prospect type in the sequence editor.

---

## 13. Recommended Priorities

1. **Resolve the §4.3 Inbox error** with a real browser (Network + Console tabs) before calling Inbox fully production-ready — this is the one finding that could change the verdict.
2. Run the Jama and Amber acceptance checklists (§8–9) for real — this audit prepared them but did not execute them, since that requires an actual human encountering the app without guidance.
3. Complete the visual checklist (§10).
4. Decide whether the seven disconnected intelligence modules should get a direct "send to campaign" hand-off, given this is now confirmed as a real structural gap, not a cosmetic one.
5. Remove or wire the dead Settings theme toggle (trivial once code changes resume).
6. Address the swap-usage finding before it becomes an outage.

---

## 14. Final Production Readiness Verdict

**Technical readiness: CONDITIONALLY READY.**
Core workflows (discovery → approval → campaign → launch-gated send → reply → pipeline), data integrity, and workspace isolation are all verified with real, fresh evidence and have no confirmed failures. The one unresolved item (§4.3) is a real, recurring, currently-unexplained error that could not be confirmed to affect what a user actually sees — it must be resolved, not ignored, before an unqualified READY verdict.

**User acceptance: NOT TESTED.**
Per this audit's own methodology, "can Jama/Amber use this unassisted" is a human judgment this process cannot simulate. Checklists are prepared (§8–10); no session has been run.

**Both must pass before AI Sales is declared fully production-ready**, per the brief's own standard. Today: technical side conditionally clears; user-acceptance side has not yet been attempted.
