# SQLite → Supabase migration report — 2026-11-09

Master Brief v3.0, Stage 1 / Phase A. Executed against the live Supabase project
(`us-east-1`, shared pooler). All seven strategy steps completed.

## 1. Backup ✅

- `backups/sales-engine-2026-11-09-pre-migration.db` (901,120 bytes), created before any
  write. The original `app/.data/sales-engine.db` remains **unchanged and in use** as the
  local dev database (`DATABASE_DRIVER=sqlite`). `backups/` is gitignored.

## 2. Audit / inventory ✅

Live SQLite inventory (table: rows): companies 153, brand_companies 153, sources 306,
company_evidence 306, discovery_jobs 17, job_results 161, audit_events 173, provider_usage 1,
brands 2 — plus users 2 and memberships 4 (**not migrated**: Supabase Auth owns identity;
SQLite dev users are local-only by design).

## 3. Migration ✅

`app/scripts/migrate-sqlite-to-supabase.ts` — dry-run by default, `--apply` to write:
- **Brand identity by slug**: SQLite brand UUIDs differ from the seeded Supabase UUIDs, so
  brands were matched by slug, configs synced onto existing rows, and all child `brand_id`
  values remapped. No duplicate brands (verified: exactly 2 rows).
- **All other rows keep their original UUIDs** — every relationship and timestamp preserved.
- Idempotent upserts on natural keys; safe to re-run.
- Result: **1,272 rows upserted** (companies 153, brand_companies 153, sources 306,
  company_evidence 306, discovery_jobs 17, job_results 161, audit_events 173,
  provider_usage 1). Zero errors.

## 4. Brand isolation / RLS ✅

- Live RLS suite re-run post-migration: **5/5 passed** (per-brand visibility, cross-brand
  join blocked, cross-brand write rejected, anonymous denied).
- `scripts/supabase-brand-isolation-check.ts` — real user JWTs against the **migrated**
  data: soley user sees exactly 70 companies and 0 of Huanda's; huanda user sees exactly 83
  and 0 of Soley's. Throwaway users cleaned up afterwards.

## 5. Integrity checks ✅

`scripts/verify-migration.ts` (SQLite vs Supabase, read-only): per-brand status distribution
identical; all 153 brand_companies rows identical on status/fit/confidence/notes;
63 non-empty notes preserved; evidence counts per company match (sample 15); 306 source
URLs preserved; original timestamps preserved (sample 10); 173 audit events preserved.
**All checks PASSED.** (One false alarm during verification: a check queried a nonexistent
`id` column on the composite-key `brand_companies` table — script bug, not a data issue;
fixed and re-verified.)

## 6. Live testing ✅

App booted on `DATABASE_DRIVER=supabase` against the migrated data: login (Supabase Auth)
PASS, dashboard PASS, companies PASS, settings driver badge PASS, zero errors in the server
log. Suite: 41 vitest + 5 live RLS + 6 browser, all green.

## 7. Rollback ✅

- Rollback manifest: `backups/migration-manifest-1794171297015.json` (every inserted row id).
- Undo command: `npx tsx scripts/migrate-sqlite-to-supabase.ts --rollback backups/migration-manifest-1794171297015.json`
  (deletes exactly the migrated rows, children first; brands untouched).
- SQLite remains the default dev driver until Supabase is declared the primary — nothing
  was destroyed.

## Known notes

- On this machine, Supabase API traffic requires the proxy env
  (`NODE_USE_ENV_PROXY=1 HTTPS_PROXY=http://127.0.0.1:7890`); irrelevant on Hostinger.
- The migrated `discovery_jobs.created_by` / `audit_events.actor_id` reference SQLite dev
  user UUIDs that intentionally do not exist in Supabase (no FK on those columns; history
  preserved verbatim).
