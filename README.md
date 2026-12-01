# Soley & Huanda — AI Sales Engine

Multi-brand B2B prospecting platform for **soleyb2b.com** (Africa-first industrial
equipment & supplies) and **huanda.shop** (international homeware wholesale buyers),
built to the PRD v2.0 in `docs/PRD_extracted.md`.

**Status: LIVE in production** at `sales.huanda.shop` (updated 2026-11-27 — the
paragraph below was stale; this project is far past Sprint 0/1). Two processes
run under PM2 from this directory: `ai-sales` (the web app) and
`ai-sales-mailer` (background mailer/IMAP worker). Deploys go through
`app/scripts/deploy.sh` (snapshot → build → health-check → auto-rollback).
Beyond the original Sprint 0/1 foundation, shipped features now include real
email sending/receiving, free email verification, AI-powered company/contact
qualification (KIE provider, live), contact CSV/XLSX import, reply-driven
opportunity detection, campaign auto-pause, ICP segment scoring, and an
autonomous Quality Control (AQC) engine — see `git log` and
`app/docs/deployment/` for the full history, and `app/docs/PHASE-4-*`/`AQC`
write-ups for specifics. The production database is the real Supabase
Postgres instance (not SQLite), confirmed migrated with RLS brand-isolation
tested against live JWTs (`app/docs/MIGRATION_REPORT.md`). Nightly database
backups run via cron (`app/scripts/backup-db.sh`, added 2026-11-27) — see that
script's header for retention policy; they are currently local to this server
only, with no offsite copy yet.

The paragraph that used to be here described an early local-dev-only state
(no email, Supabase "untested", AI "disabled") — none of that is accurate
anymore. Treat specific feature claims below with that in mind; where this
file and the actual code/git history disagree, trust the code.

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
   memberships. **Update (2026-11-27): these have in fact been executed and
   verified against the live production Supabase project** — see
   `app/docs/MIGRATION_REPORT.md` for the brand-isolation test against real
   JWTs. The line above describing them as untested was written before that
   migration and was left stale.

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

## Known limitations (honest list, updated 2026-11-27)

- Database backups exist (nightly, `app/scripts/backup-db.sh`) but are
  **local to this one server only** — no offsite/cloud copy yet. If this VPS
  is lost, backups are lost with it.
- Local dev/test on this particular Ubuntu server has a Node version gap:
  `node:sqlite`-based tests need Node 22.5+, but the default `node` in PATH
  here is 20.19.4 (Node 22 is available at `/opt/node22/bin/node` — that's
  what PM2 uses to run `ai-sales-mailer`). This doesn't affect production
  (production uses the Supabase driver, not SQLite), only local test runs on
  this box.
- Playwright (`npm run test:browser`) has a stale failed-run artifact from
  2026-11-21; it has not been re-run since against this directory to confirm
  it's fixed, to avoid risking a hiccup on the live site from rebuilding
  `.next` in place. Re-run it in a separate working copy or a low-traffic
  window before trusting it either way.
- Hunter.io contact-enrichment adapter exists but is fixture-tested only — no
  live API key configured. Several other planned contact providers are
  unimplemented.
- Google CSE discovery provider is implemented but requires API keys; CSV and
  Tavily are the exercised discovery paths.
- Website fetching from some networks is unreliable; the pipeline degrades to
  `needs_review` rather than fabricating confidence.
- Written docs (including this README, until today, and `GAP_ANALYSIS.md`
  from 2026-11-09) tend to lag real feature work by a week or more — verify
  against `git log` / code for "is X built" questions rather than trusting
  docs alone.

## Provider & cost notes

| Service | Tier used | Notes |
|---|---|---|
| Supabase | **live, provisioned** | Real production Postgres project; see `.env.local` (DATABASE_DRIVER=supabase) |
| Google CSE | optional, free 100 queries/day | Available but Tavily/CSV are the main discovery paths used |
| KIE AI qualification | **live** (`AI_PROVIDER=kie`) | Replaces the earlier deterministic-only scoring; see `app/docs/deployment/PHASE-4-KIE-AI-PROVIDER.md` |
| Deployment | **live** — this VPS, via PM2 + nginx (`sales.huanda.shop`), not Hostinger | See `app/scripts/deploy.sh` |

This table previously said everything was free/offline/not-provisioned — that
was true in Sprint 0/1 only. Specific current spend isn't tracked in this
file; check each provider's own dashboard/billing page for that.
