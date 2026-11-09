# Architecture — Soley & Huanda AI Sales Engine (Sprint 0/1)

## Overview

One Next.js application serves both brands. Every row of prospect data is
scoped to a **brand workspace**; users hold memberships in one or both brands
and switch workspaces in the UI. All queries go through a repository
interface, so the same code runs on local SQLite (dev, zero credentials) or
Supabase Postgres (production).

```mermaid
flowchart LR
  subgraph UI [Next.js App Router]
    Pages[Pages: dashboard / companies / discovery / sources / review / settings]
    API[API routes: /api/auth/* /api/export/companies]
  end

  subgraph Server [Server-only modules]
    Guard[auth guard + brand cookie]
    Repo[[Repository interface]]
    Jobs[Job runner + pipeline]
    Providers[Discovery providers: csv, google-cse]
    Fetch[polite-fetch: robots.txt, timeouts]
    Score[fitScore: deterministic weights]
  end

  subgraph Data [Data drivers]
    SQLite[(node:sqlite — dev)]
    Supabase[(Supabase Postgres + RLS — prod)]
  end

  Pages --> Guard --> Repo
  API --> Guard
  Pages --> Jobs
  Jobs --> Providers
  Jobs --> Fetch
  Jobs --> Score
  Jobs --> Repo
  Repo --> SQLite
  Repo --> Supabase
```

## Data model (both drivers share the same shape)

```mermaid
erDiagram
  brands ||--o{ memberships : has
  users ||--o{ memberships : joins
  brands ||--o{ companies : owns
  brands ||--o{ brand_companies : tracks
  companies ||--o{ brand_companies : "appears in"
  brand_companies ||--o{ evidence : "supported by"
  brand_companies ||--o{ notes : "annotated with"
  sources ||--o{ evidence : "cited in"
  brands ||--o{ discovery_jobs : runs
  discovery_jobs ||--o{ job_results : produces
  companies ||--o{ job_results : "matched to"

  brands {
    uuid id PK
    text slug UK "soley-b2b | huanda-shop"
    text name
  }
  companies {
    uuid id PK
    text name
    text domain
    text country
    text industry
    text buyer_type
    text normalized_name "dedupe key (with domain)"
  }
  brand_companies {
    uuid brand_id FK
    uuid company_id FK
    text status "new|needs_review|approved|rejected"
    int fit_score "0-100"
    jsonb score_breakdown "per-criterion points"
    text[] flags "e.g. website_unreachable"
  }
  evidence {
    uuid id PK
    uuid brand_company_id FK
    uuid source_id FK
    text kind "website|provider|seed|manual"
    text snippet
  }
  sources {
    uuid id PK
    uuid brand_id FK
    text url
    text title
    text usage_rights
    timestamptz accessed_at
  }
  discovery_jobs {
    uuid id PK
    uuid brand_id FK
    jsonb filters
    text status "queued|running|succeeded|failed"
    int attempts
    int found_count, accepted_count, duplicate_count, rejected_count, needs_review_count
  }
```

### Phase C additions (migration 0002, additive)

All five tables are brand-scoped with RLS (members read own brand; editors
= admin+researcher write research data; segments are admin-managed; sales is
read-only) and reference `brand_companies(brand_id, company_id)` with
composite foreign keys — no record can point at a company outside its brand.

```mermaid
erDiagram
  brand_companies ||--o| account_profiles : "1:1 research"
  brand_companies ||--o{ signals : "sourced signals"
  brand_companies ||--o{ contacts : "decision-makers"
  brand_companies ||--o{ qualification_scores : "score history"
  brands ||--o{ icp_segments : "configurable ICPs"

  icp_segments {
    uuid id PK
    uuid brand_id FK
    text name "unique per brand"
    bool is_active
    jsonb countries, industries, company_types "…8 criterion lists"
    jsonb scoring_weights "null = inherit brand"
  }
  account_profiles {
    uuid brand_id PK,FK
    uuid company_id PK,FK
    text business_model "null = unknown"
    jsonb documented_projects
    text confidence "low|medium|high"
    timestamptz researched_at, data_freshness_at
  }
  signals {
    uuid id PK
    text category "12 allowed values"
    uuid source_id FK "NOT NULL — every signal is sourced"
    text status "active|expired|dismissed"
    timestamptz published_at, expires_at
    "unique (brand, company, source, category) — idempotent"
  }
  contacts {
    uuid id PK
    text full_name "normalized_name generated for dedupe"
    text email_status "unknown|found|verified|invalid"
    text review_status "pending|approved|rejected"
    uuid source_id FK "NOT NULL"
  }
  qualification_scores {
    uuid id PK
    int icp_fit, product_relevance, buying_intent "0-100 or NULL"
    int contact_quality, evidence_confidence, commercial_potential
    int composite "from present dimensions only"
    text model, scoring_version
  }
```

The deterministic fit-1.1.0 engine is unchanged; `server/scoring/
qualification.ts` maps its breakdown into the six dimensions
(industry+buyerRole+geography → icp_fit, sourcing → product_relevance,
signal → buying_intent, confidence → evidence_confidence; contact_quality
and commercial_potential stay NULL). Rescore and the discovery pipeline
append a `qualification_scores` history row per company.

SQLite parity: `server/db/migrations-sqlite.ts` applies the same tables via
a versioned `schema_migrations` mechanism (baseline CREATE IF NOT EXISTS is
not enough for existing dev databases).

### Phase D additions (migration 0003, additive) — provider engine

PERMA architecture: **free mode is the permanent foundation; paid providers
are optional upgrades.** Three platform-level tables plus contact extensions:

- `provider_settings` (one row per adapter: kind, free/paid tier, enabled,
  per-call cost, monthly/daily caps, priority) — platform-level, members read,
  any-brand admins write.
- `budget_settings` (singleton: `free_only` default true,
  `monthly_budget_cents` default 0, optional daily paid-call cap).
- `provider_attempts` (append-only usage log: provider, operation, status,
  error, calls, cost, results, duration) — brand-scoped, RLS-isolated.
- `contacts`: `email_status` widened to
  `unknown|found|generated|verified|accept_all|invalid`, plus `phone` and
  `discovered_by`; partial unique index `unique (brand_id, lower(email))`
  enforces one address per brand across providers.

Router (`server/contacts/router.ts`) selects eligible providers (enabled ∧
configured ∧ budget/quota checks), records every outcome, falls through on
failure, and enforces a per-provider cooldown. Free contact providers:
`team_page` (robots-aware website extraction), `google_cse_contact`
(free-tier snippets), `email_pattern` (internal candidate generation — always
`email_status='generated'`). Paid adapters (Hunter.io) ship disabled and
require an admin-approved budget. Email `verified` is reachable only via
`applyEmailVerification` with a genuine verifier response.

## Discovery pipeline (idempotent)

```mermaid
flowchart TD
  A[Job queued: filters + target count] --> B[Provider fetch: CSV rows or Google CSE results]
  B --> C[Normalize: name, domain, country, buyer type]
  C --> D{Dedupe per brand\n(domain OR normalized name)}
  D -->|duplicate| E[Record job_result: duplicate]
  D -->|new| F[Fetch homepage robots-aware, honest UA]
  F --> G[Insert source + evidence rows]
  G --> H[Score: fit 0-100 with breakdown]
  H --> I{Flags? e.g. website unreachable}
  I -->|yes| J[status = needs_review]
  I -->|no| K[status = new]
  J --> L[Review queue → human approve/reject with note]
```

Guarantees:

- **Idempotency**: re-running the same input creates no new companies; every
  re-seen record is counted as a duplicate (integration-tested).
- **Traceability**: no company exists without at least one `sources` row and
  one `evidence` row. Seed imports carry the official website as the source.
- **Honesty**: failed fetches lower confidence and set flags; nothing is
  invented to fill gaps.
- **Robots & etiquette**: `polite-fetch` checks robots.txt (cached per origin),
  identifies itself via `DISCOVERY_USER_AGENT`, and enforces
  `JOB_FETCH_TIMEOUT_MS`.

## Scoring (deterministic, `AI_PROVIDER=none`)

| Criterion | Weight | Signal |
|---|---|---|
| Geography fit | 30 | Target region match (Africa for Soley; UK/EU/intl for Huanda) |
| Industry fit | 25 | Sector keywords vs brand niches |
| Buyer-type fit | 20 | manufacturer / distributor / retail chain / mine … |
| Evidence strength | 15 | Reachable website, corroborating sources |
| Data completeness | 10 | Country + industry + domain present |

The exact weights and keyword tables live in `src/server/scoring/fitScore.ts`
and are unit-tested. An AI provider interface (`src/server/ai/`) is wired for
Sprint 2 qualitative scoring but is off by default.

## Background jobs

- `discovery_jobs` rows are the queue: `queued → running → succeeded|failed`.
- A worker (`npm run worker`) or the UI button "Run next job now" claims the
  oldest queued job with a lease (`claimNextJob`), so crashes don't lose work.
- Failures retry up to `JOB_MAX_ATTEMPTS` with attempt counting persisted via
  `increment_job_attempts` (SQL RPC on Supabase; equivalent update on SQLite).

## Auth & isolation

- **Dev (sqlite)**: users table with bcrypt hashes; login sets an HMAC-signed
  `se_session` cookie; brand selection sets `se_brand`. Middleware guards all
  app routes (only `/login` and `/api/auth/login` are public).
- **Prod (supabase)**: Supabase Auth via `@supabase/ssr`; RLS policies on every
  table restrict rows to the caller's brand memberships. Migration:
  `supabase/migrations/0001_init.sql` (committed, pending live validation).

## Testing strategy

| Layer | Scope | Files |
|---|---|---|
| Unit | normalization, CSV parsing, scoring weights | `tests/unit/*` |
| Integration | full pipeline on temp SQLite: dedupe rerun, brand isolation, evidence rows, needs_review flags, provider failure handling | `tests/integration/*` |
| E2E (HTTP) | real `next start` server: 401s, login, dashboard, discovery import, export, dedupe, brand cookie isolation | `tests/e2e/http.e2e.test.ts` |

34 tests total, all green (`npm test`). Browser automation (Playwright) and
Supabase RLS tests are on the backlog.
