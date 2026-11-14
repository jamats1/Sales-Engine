# Phase 3B — Responsive layout fixes + audit logging gap closed

**Date:** 2026-11-14
**Deployed commit:** merge of `fix/responsive-and-audit-logging` (`c0c8780`) into the deployment branch.
**Status: DEPLOYED and verified, 2026-11-14.** `ai-sales` restarted once (87→88); every other PM2 process unchanged in pid, restart count, and status — including `ai-sales-mailer`, deliberately not restarted since none of this change is reachable from `scripts/email-worker.ts` (confirmed: no import of `email-actions.ts`/`business-actions.ts` from there). `.next` swapped atomically, old build kept at `app/.next.pre-c35d618-live/` for instant rollback. New `BUILD_ID` confirmed live. No new errors in the server log since the restart. No email sent, no campaign touched.

## Part 1 — Responsive layout (never tested with a real browser before this)

Built a disposable copy with synthetic data (companies, contacts, inbox threads for both brands) and drove it with a real headless Chromium browser (Playwright) across 12 main pages × 3 viewport widths (desktop 1280px, tablet 768px, mobile 390px) — 36 combinations, checking for horizontal page overflow and console errors.

**Before:** 7 of 36 flagged.
- Companies and Review pages (they share the same table component) overflowed the page horizontally at tablet (+123px) and mobile (+493px) — no scroll container around the table at all.
- Dashboard overflowed at mobile (+206px) — traced to the "Recent discovery jobs" and "Geography" cards, which live inside a CSS grid; a grid item's default minimum width is based on its own content, so without an override it refuses to shrink below that even when the grid itself is narrower than its content. Classic grid/flexbox pitfall, not something visible by reading the code casually.

**Fixes:**
- `companies-table.tsx`: wrapped the table in `overflow-x-auto`, the same pattern already used correctly on the Mailboxes page.
- `components/ui/card.tsx`: added `min-w-0` to the shared `Card` component, so this exact class of bug can't silently recur in any other grid-or-flex layout that uses a Card anywhere in the app — not just the one page where it was caught.
- `components/app-shell.tsx`: added `min-w-0` to the main content area too, as a second layer of defense.

**After:** 0 of 36 flagged for layout. The 6 remaining flagged combinations (Companies/Review, all 3 viewports) are console errors, not layout bugs — the test environment's fake `*.example.com` company domains can't resolve a real company logo, which is expected in a sandbox with fake data. Confirmed the actual code already handles a missing logo gracefully (Clearbit → Google favicon → initials fallback, all pre-existing) — not a defect, and will not occur with real company domains in production.

Screenshots of the before/after mobile views are in the session's scratch folder if you want to see them; not copied into the repo.

## Part 2 — Audit logging gap (`PHASE-2G-BACKLOG.md` item 3)

Mailbox credential changes and business-settings edits were not recorded in the audit trail at all, even though the actions themselves were already correctly restricted to admins. Added `insertAuditEvent` calls — the exact same pattern already used in 8 other places in the app — to:
- `email-actions.ts`: `createMailboxAction`, `deleteMailboxAction`, `updateMailboxLimitsAction`, `setMailboxStatusAction`, `addDomainAction`.
- `business-actions.ts`: `updateBusinessBasicsAction`, `updateBusinessProfileAction`, `setBusinessActiveAction`.

(`updateBrandWeightsAction` in `actions.ts`, for scoring weights, already had this — confirmed by reading it, not assumed, so it wasn't touched.)

**Secrets are never logged** — only non-secret facts (email address, provider, which fields changed), matching the backlog's own requirement.

**Verified for real, through the actual UI, not just a unit test:** logged in, opened the Mailboxes page, filled in the real "Connect a mailbox" form (including a password), submitted it, then deleted it — and confirmed directly in the database:
- Both a `create` and a `delete` audit row were actually written, with the real timestamp, email address, and provider.
- The password typed into the form does not appear anywhere in either row's logged data.

## Testing

- `npm run typecheck` — clean.
- `npm run build` — succeeds.
- `npx vitest run` — 355 passed, 55 skipped, 1 pre-existing unrelated failure (same Saturday-only test-date flake documented in Phase 3A — today is Saturday).
- Live Supabase RLS/brand-isolation tests re-run against the real production database as a final check (not just once, early in the engagement): **all 43 passed** — `rls`, `rls-3a/3b/3c/3d`, `rls-phase-c/d/e/f`. Both businesses remain fully isolated from each other.
