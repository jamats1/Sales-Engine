# Phase D Report — Provider Engine (PERMA: Free-First, Paid-Optional)

**Status:** Implemented, tested, merged. Governing document: `SALES ENGINE PERMA.txt`
(free mode is the permanent foundation; paid providers are optional upgrades).
Supersedes the earlier `PHASE_D_PLAN.md` provider sequence (Hunter-first) with the
PERMA-mandated free-first architecture.

## What was built

### 1. Free discovery foundation (PERMA §1)
- `server/contacts/providers/team-page.ts` — reads the company's own public website
  (homepage + discovered team/about/contact pages, robots.txt honored, per-host
  throttling via `politeFetchHtml`). Extracts mailto: and bare emails, tel: numbers,
  and conservative person names (anchor text or email-local-part derivation).
- `server/contacts/providers/google-cse-contact.ts` — contact snippets via the
  existing Google CSE free tier (100 queries/day), incl. public LinkedIn profile
  URLs as identity evidence (no scraping).
- `server/contacts/email-patterns.ts` — internal pattern-candidate generation
  (first.last@, flast@, …). Output is always `email_status='generated'`.
- `server/contacts/providers/hunter.ts` — optional PAID Hunter.io adapter
  (domain search + verifier). Ships disabled; fixture-tested only (no live key).

### 2. Intelligent provider router (PERMA §2)
- `server/contacts/router.ts`: `selectContactProviders` (pure eligibility policy)
  + `runContactEnrichment` (pipeline). Enforces: enabled flag, configuration,
  free-only mode, monthly budget, per-provider spend caps, daily call limits,
  priority ordering, per-provider cooldown (duplicate-enrichment prevention).
- Every provider outcome is recorded in `provider_attempts`
  (success / failed-with-error / skipped-with-reason). A provider failure never
  stops the pipeline — it falls through to the next provider.

### 3. Cost management (PERMA §3)
- `provider_settings` (one row per provider, seeded with the 8 known adapters),
  `budget_settings` (singleton: free-only ON, monthly budget $0 by default).
- Admin UI at `/settings/providers`: budget form, per-provider enable/disable +
  caps + priority, measured performance per provider, recent attempt log,
  contact-enrichment trigger. Platform governance = admin in any brand.

### 4. Unified data pipeline (PERMA §4)
- All providers write into the existing Phase C `contacts` table with
  `source_id` provenance, `discovered_by` provider name, `phone`,
  review status `pending`. No separate contact database.

### 5. Email integrity (PERMA §5)
- `email_status` extended: `unknown | found | generated | verified | accept_all | invalid`.
- `verified` requires a genuine verifier response: enforced in BOTH drivers
  (create/update throw without provider+timestamp) and via
  `repo.applyEmailVerification` (the only path that sets `verified_at`).
- `accept_all` explicitly recorded as unproven ownership, never as verified.
- MX/DNS checks are NOT used as verification (documented invariant).

### 6. Deduplication (PERMA §10.7)
- Name: existing `unique (brand_id, company_id, normalized_name)`.
- Email: new partial unique index `unique (brand_id, lower(email)) where email is not null`
  — one address per brand across all providers; duplicates merge, never duplicate.

### 7. Provider performance (PERMA §7)
- `getProviderPerformance(brandId)`: attempts, success/failure rates, results,
  cost, contacts discovered, human approval rate, emails verified,
  cost per approved contact — measured from `provider_attempts` + `contacts`.

## Migration 0003 (`supabase/migrations/0003_provider_engine.sql`)
Tables: `provider_settings`, `budget_settings`, `provider_attempts` (+ indexes).
Contacts: new CHECK (6 email states), `phone`, `discovered_by`, email-unique index.
RLS: new helpers `is_any_brand_member` / `is_any_brand_admin`; members read
settings/attempts, platform admins write settings, editors write attempts,
attempts append-only. Applied to the live project — **19 public tables, all RLS
ENABLED**; existing data untouched (companies 153 / evidence 306 / sources 306).

## Acceptance tests (PERMA §10) — all executable, all passing
| # | Requirement | Where proven |
|---|---|---|
| 1 | Operates with no paid keys | `enrichment.test.ts` free-mode run |
| 2 | Free-source discovery works | team-page fixture run creates traceable contacts |
| 3 | Fallback after API failure | failing provider recorded, run continues |
| 4 | Fallback after quota exhaustion | daily-limit skip → next provider (unit + integration) |
| 5 | Paid disabled at $0 budget | "monthly budget exhausted" skip, no contacts created |
| 6 | Usage/credit accounting | `provider_attempts` + spend/call aggregates |
| 7 | No duplicate contacts across providers | email + name dedupe assertions |
| 8 | All contacts pending approval | every created contact asserted `pending` |
| 9 | Generated never auto-verified | driver rejects bare flip; accept_all ≠ verified |
| 10 | Brand isolation | repository-level + live RLS (16/16 with real JWTs) |

## Test totals this phase
- Unit + integration (vitest): **89 passed, 16 env-skipped** (24 new Phase D tests)
- Live Supabase RLS: **16/16** (5 Sprint 0/1 + 6 Phase C + 5 Phase D)
- Browser (Playwright): **12/12** (incl. providers page + enrichment trigger)
- `tsc --noEmit` clean; `npm run build` passes

## Honest limitations
- Hunter.io adapter is fixture-tested only — no live key, no live validation.
- Team-page extraction is HTML-only: JS-rendered team pages yield little;
  name attachment is conservative by design (humans approve the queue).
- Enrichment runs synchronously with a hard cap (≤20 companies/run) — fine for
  dev/pilot; a queued job runner is the follow-up for scale.
- Apollo, HUPODATA, 易讯数据, 智拓, GetProspect, Snov.io adapters are NOT
  implemented; the router admits them via the ContactProvider interface when
  their API terms and coverage are verified (PERMA §1: verify before assuming).
- No email sending anywhere — unchanged, per standing instruction.
