# Phase 3A — Inbox/Sent detail-pane error boundary

**Date:** 2026-11-14
**Deployed commit:** `7b33981` (merge of `fix/inbox-sent-error-boundary`, which was `a7b1bad` on top of `9ae7dea`).
**Status: DEPLOYED and verified, 2026-11-14.** Rollback checkpoint: production's own pre-deploy build, kept at `app/.next.pre-7b33981-live/`; the app source itself is byte-identical to `b9a5adb` (confirmed via `git diff --stat b9a5adb HEAD -- app/` returning empty before this merge), so the already-built, already-tested `releases/phase2-final/app` worktree is also a valid full rollback target if needed.

## Deployment record

`ai-sales` restarted once (86→87); every other PM2 process (`ai-sales-mailer`, `soley-b2b`, `yiwu-wax`, `zhixin`, `soley-b2b-auto-blog`, `huanda-shop`) unchanged in pid, restart count, and status. `ai-sales-mailer` was deliberately **not** restarted — this change touches only two React error-boundary files in the Next.js app, nothing in `src/server/email/*` or `scripts/email-worker.ts`, so the mailer had nothing to pick up. `.next` swapped atomically (old build kept at `.next.pre-7b33981-live/`); new `BUILD_ID` confirmed live via HTTP; confirmed the compiled bundle for both `/inbox` and `/sent` now actually contains the new error-boundary text. No new errors in the server log in the time since the restart. No email sent, no campaign touched, no database change.

## The problem this addresses

On 2026-11-12, a real browser hit three genuine HTTP 500s in one second while background-prefetching Inbox conversations (`PHASE-2-FOLLOW-UP-FINDINGS.md`, item 1). It was investigated twice and never fixed — no commit since has touched `src/app/(app)/inbox/` (confirmed via `git log 878b5d3..HEAD -- app/src/app/(app)/inbox/`, zero results before this phase).

## What I tried this round, to actually find the root cause

1. **Real headless-browser reproduction** — built an isolated copy on a disposable SQLite database with synthetic conversations, logged in, and drove a real Chromium browser (Playwright) through the exact pattern described in the original incident: landing on one open conversation, then rapid-clicking between several others with near-zero settle time, across 5 repeated rounds. Zero failures, zero console errors.
2. **Passive prefetch observation** — loaded one conversation and idled for 3 seconds to let Next.js's own automatic viewport-based link prefetching fire on its own, capturing every RSC/prefetch request. None failed; the app's current build didn't even emit the `Next-Router-Prefetch` header I expected during this passive window.
3. **Raw concurrent request bursts** — fired genuinely simultaneous requests (via `Promise.all`, not sequential) at all 10 conversations at once, directly against the built server, carrying real `Next-Router-State-Tree` header values captured from the actual browser traffic in step 1 (not hand-guessed). Tried this with and without the prefetch marker header, and with a mismatched state tree (claiming to already be on a different thread). All returned HTTP 200.

None of this reproduced the original error. This matches what the original investigator also found — they could not force the exact failure either, even directly against the real database. The error's own stack trace pointed into Next.js's internal rendering/caching code (`cacheControl`, `fetchTags`), not this application's source, which is consistent with a rare, timing-dependent bug inside the framework's own parallel-route prefetch handling — the kind of thing that's very hard to force on demand from outside, and that has not recurred in server logs since (checked: the current error log's last restart shows no matching errors since).

## What I did instead: a real fix for the part that's actually fixable

I can't patch a bug inside Next.js's own internals, and chasing an unreproducible, non-recurring, framework-internal race further wasn't a good use of time per your own instruction to prioritize actual blockers over theoretical investigation. What **is** fixable, and genuinely was missing: **there was no error boundary scoped to the conversation detail pane at all.** If this — or anything else — ever throws while rendering one open conversation, today's code has no scoped fallback for that pane; the nearest boundary is the whole-app-section `error.tsx`, which would blank the entire page, list included, and offer only "Go to dashboard."

Added `src/app/(app)/inbox/error.tsx` and `src/app/(app)/sent/error.tsx` — scoped specifically to the detail pane (the `children` slot). Because the conversation list lives in the separate `@list` parallel-route slot, a crash in one open conversation no longer affects the list sitting right next to it. Shows "Couldn't load this conversation — nothing was lost, try again" with a retry button.

**Verified for real, not just compiled:** temporarily forced the exact same error (`TypeError: Cannot read properties of undefined (reading '0')`, gated behind a throwaway env var so it never ships) in an isolated build, drove it with a real headless browser, and confirmed: the new message renders, the conversation list stays fully visible and usable next to it, and a normal conversation (no forced error) still renders exactly as before. Then reverted the forced-error line entirely — it is not part of this commit.

## Testing

- `npm run typecheck` — clean.
- `npm run build` — succeeds.
- `npx vitest run` — 355 passed, 55 skipped, 1 pre-existing failure (`email-infrastructure.test.ts`'s guard-matrix test) confirmed **unrelated**: it fails identically on unmodified current production code, because it hardcodes "right now" as the test time and today (2026-11-14) is a Saturday, outside the fixture campaign's permitted sending days. Not touched by this phase — flagged separately below.

## Honest residual limitation

This is defense-in-depth, not a root-cause fix — the underlying rare framework-internal condition, if it exists at all, is not eliminated, because it was never actually pinned down. If it recurs, the main concrete improvement is that it will now show the user a clear, recoverable message instead of either nothing (the original silent prefetch-failure case) or a jarring full-page crash (an actual click hitting it). If it keeps recurring at any real frequency going forward, that would be the signal to open a real Next.js framework issue with the captured evidence, rather than continuing to guess at it from the application side.

## Side finding, not fixed, not part of this phase

`tests/integration/email-infrastructure.test.ts`'s guard-matrix test uses the actual current wall-clock date instead of a fixed day, so it fails on any Saturday/Sunday the fixture campaign doesn't permit sending on — a pre-existing test-hygiene issue, unrelated to this fix, confirmed present on unmodified production code too. Noted for a future small cleanup; not blocking.
