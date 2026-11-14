# Phase 4C — Unread/read indicators

**Date:** 2026-11-14
**Candidate branch:** `feature/phase4-unread-indicators`, commit `dcb90c4`, built and tested in isolated worktree `releases/phase4-unread/app`.
**Status: NOT DEPLOYED.** Built, tested, and verified in isolation only. Production untouched.

## What this closes

Item #4: the Inbox had no unread/read distinction at all — confirmed absent in the original review. New inbound mail (a new sender, a reply, or a bounce) now marks its thread unread; opening it marks it read. Unread threads show a dot + bold text in the list; the sidebar "Inbox" link shows a live count badge.

## Testing

6 new tests, full suite 373/373 passing. One real gap caught by the tests themselves, not assumed clean: `ingestBounce` has two branches (brand-new thread vs. an existing one it found via headers) — the first pass only wired the new-thread branch, the test for the existing-thread branch failed honestly, found it, fixed it, reran clean. Verified for real through the UI: seeded 4 alternating read/unread threads, confirmed the dot/bold styling and a "2" badge matched exactly, opened one, confirmed both the dot and the badge count updated correctly — before/after screenshots match the code's intent, not just the database.

## Deployment note for when approved

This touches `send.ts`/`sync.ts` (both used by `ai-sales-mailer`) — both `ai-sales` and `ai-sales-mailer` will need restarting, same as Phase 4B. Migration (`supabase/migrations/0017_thread_unread.sql`) is additive (one new column, default `true`, nothing existing touched).
