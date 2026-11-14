# Phase 4K — Wire Business Profile to real scoring, and fix a real save-500

**Date:** 2026-11-14
**Candidate branch:** `feature/phase4-targeting-sync`, built and tested in isolated worktree `releases/phase4-targeting-sync/app`.
**Status: NOT DEPLOYED.** Built, tested, and verified in isolation only. Production untouched.

## What this closes

A full-app audit found the Business Profile page (Settings → Project Scope → a business) has real, working fields for Industries, Buyer personas, Target countries etc. — but saving it only ever wrote to `business_profile`, a table the real scoring engine (`fitScore.ts`) never reads. Editing "Industries" there looked like it should change targeting and silently did nothing — a real trap.

## A second, more urgent bug found while testing this

**The "Save business profile" and "Save basics" buttons on this page are returning HTTP 500 in production right now**, for both real businesses, and have been since whenever this page was built — confirmed by testing the unmodified, currently-live code directly before touching anything. Root cause: `business-actions.ts` ended with `export { BUSINESS_MODELS };`, re-exporting a plain array from a `"use server"` file — Next.js requires every export of such a file to be an async function, so this broke every action in that file (not just these two). Nothing in the app actually imports `BUSINESS_MODELS` from there (both real consumers already import it directly from `business-profile.ts`), so the dead re-export is simply removed. This fix is bundled into this same deploy since the targeting-sync feature depends on this page's save button working at all.

## What changed

- Industries and Buyer personas now also write into `targetConfig.industries`/`.buyerTypes` — the fields scoring actually reads.
- Four new fields added to the same page (Target country codes, Industry/Buyer/Signal keywords, Excluded keywords) for the scoring data that has no `business_profile` equivalent at all (hand-tuned matching keywords, e.g. "borehole"/"mine" for an industrial business) — pre-filled from whatever's already live, never guessed.
- Two-layer safety against data loss: the form's default value falls back to the real `targetConfig` value when `business_profile` is empty (true for both real businesses today), and the save action itself keeps the existing value on any blank submission for all 7 scoring fields — holds even if a future form or caller sends one blank.
- Removed the dead `BUSINESS_MODELS` re-export (the real-bug fix above).
- Replaced this file's one unique pattern (binding extra args to a server action from inside a client component via `.bind()`, used nowhere else in the codebase) with the plain hidden-input pattern already proven everywhere else in the app.

## Testing

5 new integration tests + a new static-analysis test (`use-server-exports.test.ts`) that scans every `"use server"` file and fails if any export isn't an async function — verified it actually catches the exact bug by temporarily reintroducing it. Full suite 409/409.

Verified for real in a browser against the built app: confirmed the Industries/Buyer personas/scoring fields pre-fill from real production-shaped data, saved a real change, reloaded and confirmed nothing was wiped and the real change persisted, and confirmed both "Save basics" and "Save business profile" return 200 (both 500'd before this fix, on the unmodified code too).

## Deployment note for when approved

Touches only Settings pages and a server action — `ai-sales-mailer` does not need restarting. No schema/migration change.
