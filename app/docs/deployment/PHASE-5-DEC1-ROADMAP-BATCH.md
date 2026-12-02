# Phase 5 — Dec 1 roadmap batch (Release 1, items 1–7)

**Date:** 2026-12-02
**Branch:** `feature/ai-sales-rebrand-deployment`
**Commit deployed:** `7c1adb0`
**Status: DEPLOYED and verified, 2026-12-02.** Full suite 561/561 passing (run under
Node 22, which `node:sqlite` requires — the shell's default `node` was v20 and gave a
false failure signal; re-ran with `/opt/node22/bin` on `PATH`, matching what PM2 already
uses in production). `next build` clean. `scripts/deploy.sh` ran its own snapshot +
build + restart + health check (HTTP 302) without needing rollback. Independently
re-checked `/`, `/inbox`, `/sent`, `/pipeline`, `/analytics` (all 302 — expected
redirect-to-login, not an error) and `pm2 logs ai-sales` (clean startup, no errors
beyond the expected experimental-SQLite warning).

## Context

All of this traces to `docs/roadmap/FINAL_PRODUCT_IMPLEMENTATION_ROADMAP.md`, written
earlier the same day (commit `69c0a7b`) from a three-stream architecture/product/UX
audit. Items 1–2 (P0) and 3–7 (P1) — everything in "Release 1" except item 8
(database driver de-duplication, explicitly deferred pending a user scope decision) —
were built and committed between 09:09 and 14:47 UTC on 2026-12-01, but the running
build on the server at that point only reflected up through item 2; items 3–7 sat
committed-but-undeployed until this deploy.

## What shipped live in this deploy

1. **Discovery job worker as a persistent PM2 process** (`991b240`) — `ai-sales-worker`
   now runs `src/server/jobs/runner.ts` continuously instead of jobs only running
   inline. Confirmed online in `pm2 list`, picked up the restart in this deploy.
2. **Orders / revenue tracking** (`38bbe89`..`ced899f`) — new `orders` table (one per
   opportunity, brand-scoped), `createOrder`/`getOrderByOpportunity`/
   `sumOrderValueByBrand` on both DB drivers, a "Mark Won" form on the Pipeline page,
   and a Revenue KPI on Analytics.
3. **Inbox/Sent breadcrumb + title fix** (`7677253`) — `app-shell.tsx`'s `TITLES`
   lookup now has entries for `/inbox` and `/sent`.
4. **7 stale browser-test assertions fixed** (`32beb77`) — `smoke.spec.ts` no longer
   fails on outdated heading text for login/contacts/pipeline/awards/segments/signals.
5. **SendGrid webhook signature verification** (`b8c84d0`) — forged/unsigned SendGrid
   webhook payloads are now rejected the same way the other providers' already were.
6. **AI-expenditure tracking** (`4747c66`) — real token usage/cost now recorded per
   brand/feature, visible on Analytics.
7. **Conversation abstraction + WhatsApp schema groundwork** (`7c1adb0`) — new
   channel-agnostic tables added alongside the existing email tables; email's own
   logic is unchanged (no retrofit). WhatsApp-specific sending/receiving is NOT built
   yet — this is schema-only groundwork per the roadmap's explicit sequencing (item 7
   before item 10).

Also included (same batch, not separately itemized in the roadmap): a tracking-link
rendering fix in the Inbox thread view (`1dcbf76`) and two small fixes from a final
review pass (`765d151`).

## Testing

- `npm test` under Node 22: 561 passed, 55 intentionally skipped (Supabase-only
  integration tests that don't run against the local SQLite test driver).
- `next build`: clean, no new warnings beyond the existing experimental `node:sqlite`
  notice.
- Live site: health check (built into `deploy.sh`) + independent manual check of 5
  key routes, all healthy; PM2 logs clean on startup.
- Did not additionally run `npm run test:browser` (Playwright) for this deploy — the
  7 assertions it previously failed on were already fixed and verified in their own
  commit (`32beb77`) earlier the same day.

## Not done in this deploy

- **Item 8 (database driver de-duplication)** — still deferred. Needs the user to pick
  big-bang vs. incremental before any code is touched (see roadmap §8).
- **Item 10 (actual WhatsApp channel)** — blocked on Meta Business verification/template
  approval, not a coding task; depends on item 7 above, which is now in place.
- Everything in P2/P3 of the roadmap — untouched, not required to call Release 1 done.
