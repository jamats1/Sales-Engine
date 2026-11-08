# Soley & Huanda — AI Sales Engine (Sprint 0 + Sprint 1)

Multi-brand B2B prospecting platform for **soleyb2b.com** (Africa-first industrial
equipment & supplies) and **huanda.shop** (international homeware wholesale buyers),
built to the PRD v2.0 in `docs/PRD_extracted.md`.

**Status: Sprint 0 and Sprint 1 complete.** Foundation, authentication, database,
brand workspaces, company discovery (CSV import + provider abstraction),
normalization, deduplication, deterministic AI-readiness scoring, evidence
tracking, and the prospect management dashboard all work locally with tests.
Email automation (Sprint 2+) is intentionally **not** built yet.

## Stack

- **Next.js 15** (App Router) + **TypeScript** (strict) + Tailwind CSS
- **Data layer**: repository interface with two drivers —
  - `sqlite` (default): zero-credential local dev, Node built-in `node:sqlite`
  - `supabase`: Postgres + RLS via `@supabase/ssr` / `@supabase/supabase-js`
    (migration committed in `supabase/migrations/0001_init.sql`; **untested
    against a live Supabase instance** — see Known limitations)
- **Auth**: dev driver = bcrypt password hashes + HMAC-signed session cookie;
  Supabase Auth when the Supabase driver is configured
- **Jobs**: idempotent background discovery jobs (DB-backed queue, claim/retry),
  runnable via a worker process or on-demand from the UI
- **Tests**: Vitest — unit, integration, and HTTP-level e2e against `next start`
- Target deployment: Hostinger (Node.js hosting) with managed Supabase Postgres

## Repository layout

```
app/                  Next.js application (all runnable code lives here)
  src/app/            Routes: login, dashboard, companies, discovery, sources,
                      review, settings + /api/auth/*, /api/export/companies
  src/server/         Server-only code
    db/               Repository interface + sqlite & supabase drivers + schema
    discovery/        Provider abstraction (csv, google-cse) + registry
    jobs/             pipeline.ts (normalize→dedupe→evidence→score) + runner.ts
    scoring/          fitScore.ts — deterministic 30/25/20/15/10 weighted score
    fetch/            polite-fetch.ts — robots.txt-aware, honest UA, timeouts
    ai/               AI qualification provider interface (off by default)
  scripts/            CLI: dev-seed, import-csv, worker, approve-verified,
                      count-status
  tests/              unit / integration / e2e (34 tests)
seeds/                Researched company lists (50 Soley + 60 Huanda, verified)
supabase/             0001_init.sql (schema + RLS + RPC), seed.sql
docs/                 PRD extract, architecture, backlog
```

## Getting started (Windows, local dev — no credentials needed)

Prerequisites: Node.js 20+ (developed on Node 24), npm. No Docker required.

```bash
cd app
npm install            # if registry is slow: --registry=https://registry.npmmirror.com
copy .env.example .env.local
npm run seed:dev       # creates .data/sales-engine.db, brands, dev users
npm run dev            # http://localhost:3000
```

Dev logins (from `.env.example`):

| Role       | Email                        | Password              |
|------------|------------------------------|-----------------------|
| Admin      | admin@salesengine.local      | change-me-admin       |
| Researcher | researcher@salesengine.local | change-me-researcher  |

### Import the researched company lists

```bash
cd app
npm run seed:dev
npx tsx scripts/import-csv.ts soley-b2b ../seeds/soley_companies.csv 50
npx tsx scripts/import-csv.ts huanda-shop ../seeds/huanda_companies.csv 60
```

Each row is normalized, deduplicated (per brand, by domain + name), fetched
(robots.txt-aware homepage fetch for website evidence), scored, and stored with
its source + evidence rows. Companies whose websites cannot be reached from
your network are flagged `needs_review` instead of being silently dropped.

> Note: from networks that geo-block foreign sites (or against Cloudflare-fronted
> retailers), many homepage fetches fail — that is expected and honest: the
> record stays in the review queue with a `website_unreachable` flag. For
> hermetic runs set `DISCOVERY_SKIP_WEBSITE_FETCH=1`.

### Useful commands

| Command | Purpose |
|---|---|
| `npm run dev` / `build` / `start` | Next.js lifecycle |
| `npm test` | All 34 tests (unit + integration + e2e; e2e needs `npm run build` first) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run worker` | Background job worker (claim → run → retry with backoff) |
| `npm run import:csv -- <brand> <file> [count]` | CLI discovery import |
| `npx tsx scripts/approve-verified.ts` | Approve needs_review rows with an audit note |
| `npx tsx scripts/count-status.ts` | Print per-brand company counts by status |

## Switching to Supabase (production path)

1. Create a Supabase project; run `supabase/migrations/0001_init.sql` then
   `supabase/seed.sql` in the SQL editor.
2. Fill `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
   `SUPABASE_SERVICE_ROLE_KEY` in `.env.local` and set `DATABASE_DRIVER=supabase`.
3. Auth switches to Supabase Auth (the dev cookie login is disabled).
4. RLS policies restrict every table to the authenticated user's brand
   memberships. **These policies are committed but have not been executed
   against a live instance yet** — validate them (e.g. with `supabase test db`)
   before relying on them.

## What works today (Sprint 0/1 acceptance)

- Login/logout, role-based guard (admin/researcher), brand switcher with
  per-brand data isolation
- Dashboard with per-brand KPIs (totals by status, country, fit band)
- Companies list: filter/sort/search, bulk review actions, CSV export
- Company detail: fit score breakdown, evidence list, sources, editable notes
- Discovery: CSV upload or Google CSE provider, on-demand "run next job",
  retry with attempt counting; jobs are idempotent (re-importing the same CSV
  yields 0 new, N duplicates — covered by tests)
- Sources page: every piece of evidence links to its source with accessed-at
  timestamps and usage-rights notes
- Review queue: `needs_review` companies with reason flags
- **110 genuine, researched companies** (50 Soley + 60 Huanda), each with a
  traceable official-website source; all domains verified during seed research
  on 2026-11-09

## Known limitations (honest list)

- The **Supabase driver and RLS policies have never been executed** against a
  live Supabase project. Local dev and all tests run on the SQLite driver.
- No browser-level (Playwright) tests; e2e is HTTP-level against `next start`.
- Google CSE discovery provider is implemented but requires API keys; the CSV
  provider is the exercised path.
- AI qualification (Kimi/DeepSeek) ships as a provider interface with
  `AI_PROVIDER=none` default — scoring today is fully deterministic and
  explainable (weights in `src/server/scoring/fitScore.ts`).
- No email finding/verification/sending (Sprint 2+ by design).
- Website fetching from some networks is unreliable; the pipeline degrades to
  `needs_review` rather than fabricating confidence.

## Provider & cost notes

| Service | Tier used | Cost so far |
|---|---|---|
| Supabase | not yet provisioned | $0 |
| Google CSE | optional, free 100 queries/day | $0 |
| Kimi / DeepSeek qualification | disabled (`AI_PROVIDER=none`) | $0 |
| Hostinger deployment | not yet done | $0 |

Everything in Sprint 0/1 runs entirely free and offline.
