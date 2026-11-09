# Phase C Implementation Report — Commercial Intelligence Data Foundation

Date: 2026-11-09
Branch: `feature/phase-c-commercial-intelligence` (not merged to main)
Scope: KIMI EXECUTION ORDER Phase C — migration 0002, dual drivers, tests,
first commercial-intelligence UI. Non-goals respected: no RFQ changes, no
email automation, no opportunity/engagement tables, no AI calls required.

## 1. Migration files created

- `supabase/migrations/0002_commercial_intelligence.sql` — 5 tables + RLS
  (11.6 KB). Applied to the live Supabase project via
  `scripts/supabase-apply.ts` (extended to run 0002).
- `app/src/server/db/migrations-sqlite.ts` — versioned SQLite migration
  mechanism (`schema_migrations` table; 0002 applied transactionally,
  recorded once). Existing dev databases are upgraded additively; baseline
  `CREATE TABLE IF NOT EXISTS` alone was not sufficient.
- `supabase/migrations/0001_init.sql` — made genuinely idempotent
  (`drop policy if exists` before each `create policy`; resulting database
  state identical). Required because the apply script re-runs 0001.

## 2. Database schema changes (all additive; no 0001 table altered)

| Table | Key facts |
|---|---|
| `icp_segments` | id PK; unique (brand_id, name); 8 JSONB criterion lists + scoring_weights (null = inherit brand); is_active; admin-managed |
| `account_profiles` | PK (brand_id, company_id); composite FK → brand_companies; all content fields nullable (unknown stays NULL); confidence low/medium/high; researched_at / data_freshness_at |
| `signals` | 12-category CHECK; source_id NOT NULL (every signal sourced); status active/expired/dismissed; expires_at; unique (brand_id, company_id, source_id, category) for idempotent ingestion |
| `contacts` | generated `normalized_name` (lower+trim) with unique (brand_id, company_id, normalized_name); email_status unknown/found/verified/invalid; review_status pending/approved/rejected; source_id NOT NULL |
| `qualification_scores` | append-only history; six dimensions each nullable + CHECK 0–100; composite nullable; explanations JSONB; model + scoring_version |

Composite FKs on all four brand-company tables prevent associating a record
with a company outside the stated brand (verified live — see §5).

## 3. Repository changes

- `types.ts`: 5 entity types + inputs + enums (`SIGNAL_CATEGORIES` etc.);
  Repository interface extended with 19 methods (segments 5, profiles 3,
  signals 4, contacts 4, qualification 3).
- `sqlite.ts` and `supabase.ts`: **every new method implemented in both
  drivers** (no single-driver gaps). Identical semantics: idempotent signal
  insert (ON CONFLICT DO NOTHING / upsert-ignoreDuplicates + re-read),
  contact dedupe via normalized name, verified-email invariant
  (`verified` requires verificationProvider + verifiedAt, enforced in both
  drivers), composite-FK enforcement.
- `server/normalize/name.ts`: `normalizePersonName` (whitespace-collapsed
  canonical form before insert so the generated column dedupes correctly).
- `server/scoring/qualification.ts` (new): `computeComposite` (present
  dimensions only; null when all null), `validateQualificationDimensions`,
  `missingDimensions`, `mapFitScoreToQualification` — deterministic mapping
  of fit-1.1.0 (industry+buyerRole+geography→icp_fit, sourcing→
  product_relevance, signal→buying_intent, confidence→evidence_confidence;
  contact_quality + commercial_potential always NULL).
- `rescore.ts` + `jobs/pipeline.ts`: append a qualification_scores history
  row per company (fit-1.1.0 behavior itself unchanged).

## 4. SQLite parity

Same tables, same constraints (CHECKs, composite FKs, generated column,
partial index on active-signal expiry), same repository behavior. Migration
mechanism tested against a simulated pre-0002 database file: upgrade
succeeds, pre-existing rows untouched, re-open is a no-op.

## 5. RLS results (live Supabase, real JWTs)

`tests/integration/rls-phase-c.supabase.test.ts` — 6/6 passed:

- Soley admin sees only Soley rows in all 5 tables; Huanda likewise.
- Anonymous reads return 0 rows from all 5 tables.
- Cross-brand writes (segment, contact) rejected.
- Sales role: reads own-brand contacts, insert rejected. Researcher: inserts
  signals, ICP-segment insert rejected (admin-only).
- Composite FK rejects a signal tying Soley to a Huanda company even via
  service role.

Existing `rls.supabase.test.ts` — 5/5 passed unchanged. Both runs live
through the local proxy (RUN_SUPABASE_TESTS=1, HTTPS_PROXY set).

## 6. Test results

- Unit: 53 passed (12 new: qualification mapping, composite, NULL handling,
  validation).
- SQLite integration: 12 new passed (CRUD all 5 entities, composite FK,
  dedupe, idempotency, verified-email invariant, schema upgrade, data
  preservation) + all Sprint 0/1 integration tests unchanged and passing.
- Live RLS: 11/11 passed (see §5). When the proxy is off these self-skip —
  skipped is never counted as passed.
- Browser (Playwright, production build): 10/10 passed — 6 pre-existing
  (dashboard, companies, evidence, review, settings, brand isolation) plus
  4 new (segments, signals, contacts, company-detail Phase C sections).
- `tsc --noEmit` clean.

## 7. UI functionality (real repository data, no mocks)

- `/segments` — ICP segment management: create (admin), activate/deactivate,
  criterion lists displayed; brand fallback noted.
- `/signals` — list with status filter, record form (source URL required),
  dismiss/reactivate.
- `/contacts` — approval queue with pending counts, add-contact form
  (source required, emails enter as `found`/`unknown`, never `verified`),
  approve/reject.
- Company detail — account research profile form (evidence URL optional),
  six-dimension qualification card (latest + history count, "not yet
  assessed" surfaced), contacts and signals sections for the account.
- Navigation extended (ICP Segments, Signals, Contacts). Role rules:
  segments admin-only; research data editable by admin/researcher; sales
  read-only (enforced in actions + RLS).

## 8. Remaining limitations

- ICP segments exist but **discovery/scoring do not consume them yet**
  (brand-level target_config remains the operative config; segment-aware
  scoring is a Phase C-followup/Phase D decision).
- Account-profile evidence linkage is application-level (optional source
  URL on save); the database does not enforce per-field evidence.
- Contacts are manual-entry only; no discovery/verification provider yet
  (Phase D). Email verification requires a genuine verifier integration —
  the `verified` state cannot be reached from the UI today.
- Signals are manual-entry only; no automated monitoring jobs yet.
- Supabase is applied and RLS-verified, but the app still defaults to the
  SQLite driver locally (`DATABASE_DRIVER=sqlite`); switching the dev
  default remains an open owner decision.
- `documented_projects` editing UI not included (field exists in schema;
  JSON editing UI deferred).

## 9. Commits

Pushed to `feature/phase-c-commercial-intelligence`. Per the execution
order, **not merged into main** — merge awaits owner acceptance.

## 10. Recommended Phase D tasks

1. Contact discovery adapters (Hunter.io / Apollo) feeding the pending
   review queue; email verification adapter writing verified_at +
   verification_provider.
2. Signal monitoring jobs (Google CSE / RSS / tender portals) through the
   existing provider abstraction, with expiry refresh.
3. Segment-aware scoring: fitScore accepts an optional segment override;
   discovery jobs take `icp_segment_id`.
4. Buying-committee map view per strategic account (contacts + roles).
5. Gap-analysis Stage 4 closeout once contacts flow end-to-end.
