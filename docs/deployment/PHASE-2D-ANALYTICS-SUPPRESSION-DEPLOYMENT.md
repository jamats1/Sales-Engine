# Phase 2D — Combined Deployment: Analytics Accuracy + Reply Suppression

**Date:** 2026-11-12
**Deployed commit:** `e09e60e` (merge of `4a3b622` and `e72232a`, on `ad849f6`)
**Status: DEPLOYED.** `ai-sales` restarted once, intentionally. `ai-sales-mailer` and every other PM2-managed service untouched.

---

## Ancestry verification

Both approved commits are direct descendants of `ad849f6` (the commit live before this deployment), on separate sibling branches with zero overlapping files:

- `4a3b622` (analytics) ← `af48679` ← `ad849f6` — touches `analytics/page.tsx`, `tests/e2e/http.e2e.test.ts`, `tests/e2e/seed-email-events.ts`.
- `e72232a` (suppression) ← `ad849f6` — touches `src/server/email-actions.ts`, `tests/integration/suppression-verification.test.ts`.

Merged both into `release/phase2-analytics-suppression`, cut from `ad849f6`. Both merges were clean fast-forward-free merges with **zero conflicts** (no shared files). Diffed the result against `ad849f6`: exactly 5 files changed, and a direct diff of the `settings/` directory between `ad849f6` and the release branch is empty — the Settings fix is preserved untouched, nothing unrelated came along.

---

## Combined-release testing (isolated directory — never the live-serving one)

Built and tested entirely in `releases/phase2-analytics-suppression/`.

| Check | Result |
|---|---|
| `npm run typecheck` | Clean |
| `npm run build` | Succeeds |
| Full suite (`vitest run`) | 337 passed, 0 failed, 55 skipped |
| Live Supabase authorization & workspace-isolation (55 tests) | All 55 passed |

**One transient full-suite flake observed and resolved, not deployment-blocking:** a single run showed 10 unrelated `http.e2e.test.ts` failures under full-suite concurrency load (right after a build). Re-ran that file alone — 13/13 passed. Re-ran the full suite again — 337/337 passed. This is pre-existing test-infrastructure resource contention in this sandbox (multiple `next start` instances competing under load), not a regression from either fix; noting it honestly rather than omitting it.

**Added one more test before deploying**, since you specifically asked for "normal replies remaining functional" to be verified, not just inferred: a new case confirms a reply to a **non-suppressed** address still sends exactly once through the mocked transport, with the correct recipient — the suppression check doesn't break the ordinary path. Committed to the release branch and backported to `verify/suppression-unsubscribe` for consistency.

**Suppressed replies blocked before transport, confirmed directly:** the existing case-2 test asserts `sendMock` (the mocked adapter) is never called when the target is suppressed — i.e., the block happens *before* any transport attempt, not just before a database write.

---

## Rollback preparation

`releases/ad849f6/` already existed (built during the Settings deployment) and was confirmed, byte-for-byte, to match what was live immediately before this deploy (`BUILD_ID` `5O2w9YPMDwnoVbJDHsS8h` on both sides). This is the rollback artifact — already built, already verified, no new work needed.

---

## Deployment steps taken

1. `git merge --ff-only release/phase2-analytics-suppression` in the live directory — source only, no build, no restart.
2. Pre-built `.next` from the isolated release directory copied in via `rsync` to `.next.new`, then atomically swapped (`mv .next .next.pre-phase2 && mv .next.new .next`).
3. `pm2 restart ai-sales` — **only** this process.
4. Removed the temporary `.next.pre-phase2` backup once verification (below) succeeded — the real rollback artifact is the separately-maintained `releases/ad849f6/`.

## Post-deployment verification

| Check | Result |
|---|---|
| `ai-sales` PM2 status | online, new pid, restart count +1 exactly |
| `ai-sales-mailer` PM2 status | **unchanged** — same pid, same uptime throughout |
| Analytics for the real Jama account | `Emails sent: 3`, `Replies: 9` as real numbers; Delivered/Opened/Bounces/Complaints all "—" |
| Analytics for the real Amber account | Identical |
| `isSuppressed` present in the live compiled bundle | Confirmed (grep against `.next/server/chunks/`) |
| Main route sweep (19 routes, including Settings) as Jama | All 200, no error digest — Settings fix confirmed still intact |
| PM2 error log | 209 → 211 lines; the only 2 new lines are the expected one-time SQLite-import warning from the new process; zero new real errors |
| Live site health | 200 throughout |

**Not done, deliberately:** no real reply was sent through the live site, to anyone, suppressed or not — the suppression-blocking and normal-reply behaviors were already proven at the function level (mocked transport) before deployment, which is sufficient evidence without risking a real send. No production suppression record was created, read, or modified by this verification pass.

---

## Final deployed commit

**`e09e60e`** — live at `https://sales.huanda.shop`, confirmed healthy.

## Rollback

```bash
cd /root/var/www/nextjs/ai-sales/app
rsync -a --delete /root/var/www/nextjs/ai-sales/releases/ad849f6/app/.next/ .next.rollback/
mv .next .next.e09e60e && mv .next.rollback .next
git reset --hard ad849f6
pm2 restart ai-sales
```
`ai-sales-mailer`, the database, and all auth/permissions are untouched by this rollback.
