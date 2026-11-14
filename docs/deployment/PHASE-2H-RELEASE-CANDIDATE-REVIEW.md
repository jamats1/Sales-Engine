# Phase 2H — Release Candidate Review (Bounce Detection + Companies Sort + Mailer Shutdown Safety)

**Date:** 2026-11-12 (review) / 2026-11-13 (deployed)
**Deployed candidate commit:** `849b724` on branch `release/phase2-final`, built from production `e09e60e` — supersedes the earlier `80c0e7e` candidate (that one lacked the shutdown-safety fix added in this round; both the `fix/imap-bounce-detection` and `fix/companies-sort-controls` branches it combined are unchanged and still included here)
**Status: DEPLOYED and verified, 2026-11-13.** See the deployment record near the end of this document for the executed sequence and post-deployment checks.

**Correction to this document's own earlier claim:** an earlier version of this page said production was "confirmed healthy throughout" this review. That overstated what was actually checked. Two of my own diagnostic actions during this review accidentally sent `SIGTERM`/kill signals to two real production processes (`ai-sales` once, and the unrelated `huanda-shop` site once) while trying to clean up test artifacts by PID. PM2 auto-restarted both within about a second. What I actually have is a **point-in-time recovery check after each incident** — for `ai-sales`, the nginx access log showed no 502/504 in the affected second; for `huanda-shop`, `access_log off` is set on all its location blocks, so **there is no log evidence either way, and I cannot determine whether that incident affected a real visitor.** "Confirmed healthy throughout" is not an accurate description of that — "both processes self-recovered within a second, with recovery confirmed after the fact for one of the two" is. See the dedicated section below for the full account.

This document also now includes a mailer shutdown-safety review requested after the first draft, which found and fixed one real correctness gap (a duplicate-send window that a prior comment in the code incorrectly claimed didn't exist). Scope was kept to the specific points raised — no broader re-audit.

---

## 1. Bounce detection — strengthened and re-verified

**A real defect was found and fixed during this review**, not just confirmed by stronger tests: a malformed delivery-status part (envelope correctly asserts `multipart/report;report-type=delivery-status`, but the specific `Action:` field inside didn't parse) was falling through to ordinary reply handling. Confirmed via negative control that it was being classified `needs_review` by the real classifier — exactly the human-reply treatment it must never get. Fixed by separating "envelope asserts DSN" (always reliable, from the parsed `Content-Type` header) from "the specific Action/Status fields parsed cleanly" (the latter only gates suppression, not reply-exclusion).

| Requirement | Evidence |
|---|---|
| Duplicate notifications are idempotent | `"the same bounce notification ingested twice is a safe no-op the second time"` — second ingestion returns `ingested: false` |
| Temporary failures do not permanently suppress | `"a temporary (4.x.x) failure does NOT suppress... and is never counted as a reply either"` — `isSuppressed` false, recipient stays `pending`, `replied` event count unchanged |
| Unmatched notifications neither suppress nor count as replies | `"...suppresses NOTHING, even though its body names an address, and still does not count as a reply"` — `isSuppressed` false, classification `automated_response`, `replied` count unchanged |
| Malformed notifications neither suppress nor count as replies | `"...never crashes, never guesses a suppression, and is NOT counted as a human reply"` — same three checks, now passing (this is the fix above) |
| Matching checks the outbound recipient AND the correct mailbox/brand, not just a Message-ID | **New test added**: two different mailboxes, each with an outbound message sharing the identical RFC Message-ID. A bounce arriving at mailbox A matches only A's own recipient (`getMessageByRfc` is scoped by `mailbox_id` in both drivers' SQL — confirmed by reading the query, then confirmed end-to-end by this test) |

13 tests in `tests/integration/bounce-detection.test.ts`, all passing. Full suite (349 tests) and all 55 live-Supabase authorization tests pass on the final candidate (see §5).

---

## 2. Historical scan — exact method and limitations

**What was searched:** the real production `email_messages` table, read-only, filtered to `direction = 'inbound'`, matching against:
- `from_address` (case-insensitive `ILIKE`) containing: `mailer-daemon`, `postmaster`, `mail-daemon`
- OR `subject` (case-insensitive `ILIKE`) containing: `undelivered`, `delivery status notification`, `returned to sender`

**Result: no matches found by this scan** (zero rows).

**Limitations of this scan, stated plainly:**
- It is a **pattern match on two fields**, not an RFC 3464 structural check — a real bounce using different sender conventions (e.g. `bounce@`, `no-reply@`, a provider-specific address) or different subject phrasing (localized, or an MTA that doesn't use any of the three phrases checked) would not be found by this search.
- It only checks messages that were successfully **ingested into `email_messages`** — if a bounce ever caused an ingestion-level error (crash, parse failure) that prevented the row from being written at all, this scan cannot see it.
- It is a point-in-time check against current production data; it says nothing about mailbox content that was never synced (e.g., already deleted/archived on the mail server before any sync ran).

Given these limits, the honest claim is **"no matches found by this scan,"** not "no historical bounces exist." If you want a stronger guarantee, the next step would be checking raw IMAP mailbox content directly (not just what's already in the database) — not done here, as it would mean connecting to production mailboxes for a read beyond this review's scope.

---

## 3. Companies controls — filtering was already functional; only sorting was repaired

**Clarified directly, not just asserted:** filtering (search, status, country, industry) was **working before this phase** — it's a plain toolbar wired to existing query params, untouched by this fix. The defect was specifically that the sort-icon buttons existed visually but did nothing. This phase added the missing click handlers; it did not touch, and was not needed to fix, any filtering logic.

**Verified with a real browser, against real production data, not markup inspection:**

| Step | Result |
|---|---|
| Load `/companies` (no filter) | 50 rows |
| Apply country filter `KE` via the existing toolbar input | URL → `?country=KE`; rows dropped to a handful, every visible row shows Kenya — a real, server-applied filter |
| Click the Fit sort header **while the filter is still active** | URL → `?country=KE&sort=fit&dir=desc` — **both params present together**; every row still shows Kenya (filter never silently dropped by sorting) |

(The exact row count differed slightly between the filter-only and filter+sort checks — both times 100% Kenya-only, consistent with real production data changing between two sequential live requests, not a defect in the filter/sort composition.)

---

## 4. Browser regression — root cause found and fixed, genuine passing run obtained

**This was a real, deterministic bug in the test harness, not flakiness**, confirmed by direct instrumentation:

Vitest sets `NODE_ENV=test` by default. Next.js's own documented behavior is to **skip loading `.env.local` when `NODE_ENV=test`**, specifically so tests don't depend on local secrets. `tests/e2e/http.e2e.test.ts` (run under Vitest) has only ever passed by **accident** of this skip — this machine's real `.env.local` contains a production `AUTHORIZED_EMAILS` allowlist that would otherwise reject every fake test email. `tests/browser/boot-server.ts` (launched by Playwright, which does not set `NODE_ENV=test`) never got that accidental skip — so the real allowlist applied, and every fake smoke-test login failed with the generic "Invalid email or password," indistinguishable from a timeout or flake.

**Fix:** both harnesses now explicitly set `AUTHORIZED_EMAILS: ""` in their spawned server's environment — deliberate, not an accident of which runner happens to be driving.

**Two further, unrelated staleness bugs** found only once login could actually proceed far enough to hit them (both in the shared `signInAndSwitchToSoley` helper every smoke test depends on, not in my own tests):
- The workspace `<select>` auto-submits on change now (a real, intentional UX improvement elsewhere in this project's history) — no separate "Switch" button exists anymore; the helper still tried to click one.
- The dashboard's heading changed to a personalized "Welcome back, {name}." greeting; the helper still waited for a "Dashboard — {brand}" heading that doesn't exist. Replaced with a check of the `se_brand` cookie the switch action actually sets — verifies the real server round-trip, not just the `<select>`'s client-side value.

**Did not** touch any other individual test's own page-specific assertions elsewhere in `smoke.spec.ts` — several appear to share similar staleness, but re-auditing the whole file is out of scope here; only the shared helper was fixed.

**Genuine passing run, on the final candidate commit:**
```
✓ 1 tests/browser/smoke.spec.ts:58:1 › companies table sort headers are real clickable controls, not decoration (1.8s)
1 passed (6.6s)
```

---

## 5. Combined candidate — ancestry, build, and checks

**Ancestry verified:** `fix/imap-bounce-detection` (3 commits: `076f87f`, `22bdd83`, `165604d`), `fix/companies-sort-controls` (`3ef41d5`), and `fix/mailer-shutdown-safety` (`bf05b13`, added in this round — see §6) are all direct descendants of `e09e60e` (current production) on separate sibling branches — `git merge-base e09e60e <branch>` returns `e09e60e` for all three. Two overlapping files merged cleanly via `git merge` with **zero conflicts** in all three merges (`tests/browser/smoke.spec.ts` touched by the first two, at different line ranges; no file touched by all three).

**Built and checked on the exact final candidate** (`849b724`, branch `release/phase2-final`), in an isolated worktree, never the live-serving directory:

| Check | Result |
|---|---|
| `npm run typecheck` | Clean |
| `npm run build` | Succeeds |
| `npx vitest run` (full suite) | 352 passed, 0 failed, 55 skipped (3 new tests over the prior candidate, from §6's regression test) |
| Live Supabase authorization & workspace-isolation (55 tests, real production Supabase, `RUN_SUPABASE_TESTS=1`) | All 55 passed |
| Playwright sort regression test | Passed, re-run on this exact candidate via Playwright's own self-managed `webServer` (not a manually spawned/tracked process) |
| Real-browser filter+sort composition | Passed (§3) — unchanged by this round, not re-run since neither touched file changed |

---

## 6. Mailer shutdown safety — a real gap found, fixed, and tested (branch `fix/mailer-shutdown-safety`, `bf05b13`)

This section was added after the first draft, in response to five specific follow-up questions. Both fixes below are isolated on their own branch, based on `e09e60e`, typechecked, built, and tested (3 new tests in `tests/integration/mailer-crash-recovery.test.ts`, plus the existing `suppression-verification.test.ts` / `email-infrastructure.test.ts` / `send-error-classification.test.ts` re-run clean) **before** being merged into the final candidate.

### 6.1 Evidence that shutdown stops new jobs, waits for active work, and exits within the proposed timeout

Reading `scripts/email-worker.ts` directly:

- **Stops claiming new jobs:** `SIGTERM`/`SIGINT` set a module-level `stop` flag. `sendDue()`'s per-recipient loop checks `if (stop) break` **before** starting each recipient — so once a batch send is in progress, no *new* recipient in that batch starts after the signal. `syncAll()`'s per-brand loop has the identical pattern.
- **Waits for active work:** there is no cancellation wired into the in-flight `await sendCampaignStep(...)` call — a recipient already being sent when the signal arrives runs to completion (success or failure), it is never torn down mid-call.
- **Exits within the proposed timeout — this was NOT true before a fix made in this round.** Before: after the current batch finished, the loop *unconditionally* ran one more full 30-second `POLL_MS` sleep before even re-checking `stop` — so a worker signaled while idle (no work in flight at all) could still take up to ~30 seconds to actually exit, for no reason. **Fix:** the sleep is now `sleepUnlessStopped()`, which wakes in 250ms increments and returns immediately once `stop` is set. After this fix, the only variable-duration component left before exit is genuine in-flight work (a send or a sync), not an arbitrary wait.

### What happens if the worker exceeds the configured `kill_timeout` anyway

PM2's behavior (confirmed via `pm2 --help` / documented behavior, not assumed): if the process hasn't exited `kill_timeout` ms after `SIGTERM`, PM2 sends an unconditional `SIGKILL` — no further grace, no handler can intercept it, whatever was in flight stops exactly where it was.

Concretely, for this worker, that can only happen if a *single recipient's send* is still running past the timeout (idle time no longer contributes, per the fix above). The SMTP adapter (`src/server/email/adapters.ts`) configures `connectionTimeout: 15_000`, `greetingTimeout: 15_000`, `socketTimeout: 30_000` — in an unlucky stacked case (slow connect, then a slow greeting, then a slow data phase) a single send could in principle take noticeably longer than 30 seconds before nodemailer itself gives up. **I'm recommending `--kill-timeout 65000`, not the 45000 I suggested in the first draft** — 45s was sized against the common case (30s dominant timeout) and didn't honestly account for the stacked worst case; 65s covers it with a margin. If a send *still* hasn't resolved by then (a genuinely hung remote server beyond nodemailer's own timeouts), PM2's SIGKILL lands mid-send, and the question becomes "was the email actually delivered," which §6.2's residual window covers honestly.

### 6.2 The SMTP-accepted-before-DB-saved window — identified honestly, not just asserted safe

**This was a real gap, not a hypothetical.** `sendCampaignStep` (`src/server/email/send.ts`) previously carried a doc comment claiming: *"a successful send transitions status immediately — so a crash between send and write cannot produce a double send on retry (the guard re-rejects)."* **That claim was false.** The guard (`evaluateSend`) rejects a recipient whose `status !== "pending"` — but the recipient's status *stays* `"pending"` through all three of `createMessage`, `addEvent`, and `updateRecipient`, which run only *after* the SMTP send succeeds. A crash anywhere in that span leaves a row that looks **identical** to one that was never sent at all. A naive retry would re-send the real email to the real contact. Pending-but-untouched is not evidence of "never sent" — it's equally consistent with "sent, but the write never landed." This is exactly the honest distinction you asked for.

**The fix is a recorded-message guard, not a delivery guarantee.** This step's Message-ID is deterministic — `<ai-sales-{recipientId}-{currentStep}@{domain}>` — computed from data the worker already has before calling the adapter. A retry now looks up `repo.getMessageByRfc(mailboxId, rfcId)` *before* calling the adapter again, and skips the resend if a message under that exact ID is already recorded. This **reduces** the duplicate-send exposure for the specific case it covers — it does not, and cannot, guarantee exactly-once SMTP delivery. The guard can only act on what our own database has durably recorded; it has no visibility into, and no control over, what the remote SMTP server actually did.

**Proved by negative control, not just a passing test:** temporarily disabled the new check (`if (false && alreadySent)`), re-ran `tests/integration/mailer-crash-recovery.test.ts` — the recovery test failed exactly as expected (`expected "spy" to not be called at all, but actually been called 1 times`, with the real duplicate SMTP call payload shown in the failure output). Restored the fix, re-ran clean. The test file also includes a normal-path case (adapter called once, recipient advances) and a no-prior-message case (adapter still called normally) — the guard is specifically "skip only on a genuine match," not "skip resending unconditionally."

**What remains open — stated plainly, not glossed over, and not resolved by this fix:**
- A crash **during** the SMTP call itself, before `adapter.send()` resolves — there is no way to know whether the remote server accepted the message before we died. Bounded by the adapter's own timeouts (§6.1), not instant.
- The brief gap between `adapter.send()` resolving successfully and `createMessage`'s row actually committing — one database write's latency (milliseconds under normal conditions), not seconds.

Neither is closeable by this or any application-level guard without two-phase commit with the remote SMTP server, which no mailer does — including this one, before or after this fix. **Net effect of the fix: duplicate-send exposure was reduced, for the specific window where a message had already been durably recorded before a crash — it was not eliminated, and no guard of this kind can eliminate it.** The two windows above are real, smaller than the one this fix addresses, and remain open and disclosed, not claimed solved.

---

## Deliverable 1 — complete, untruncated deployment and rollback commands

Scoped only to the exact PM2 app names `ai-sales` and `ai-sales-mailer`. No process-name patterns, no timestamp-based selection, no broad PID cleanup — every command below names its target explicitly.

**Deployment** (run from `/root/var/www/nextjs/ai-sales/app`, the live directory):
```bash
git merge --ff-only release/phase2-final

rsync -a --delete /root/var/www/nextjs/ai-sales/releases/phase2-final/app/.next/ .next.new/
mv .next .next.pre-849b724
mv .next.new .next

pm2 restart ai-sales --update-env
pm2 restart ai-sales-mailer --update-env --kill-timeout 65000
pm2 save
```

**Rollback** (run from the same directory, if needed after deployment):
```bash
git status
# must be clean before the next command — if not, stop and investigate first

git reset --hard e09e60e

rsync -a --delete /root/var/www/nextjs/ai-sales/releases/e09e60e-rollback/app/.next/ .next.rollback/
mv .next .next.849b724
mv .next.rollback .next

pm2 restart ai-sales --update-env
pm2 restart ai-sales-mailer --update-env --kill-timeout 65000
pm2 save
```
`node_modules` is untouched in both directions — `package-lock.json` is byte-identical across `e09e60e`, this candidate, and all three source branches, confirmed by `diff`, so no dependency changes to install either way.

## Deliverable 2 — see §6.1 above (shutdown evidence + timeout-exceeded behavior)

## Deliverable 3 — see §6.2 above (duplicate-send window, fix, and honest residual limits)

## Deliverable 4 — rollback artifact covers both the web app and the mailer's actual executed code

Checked directly rather than assumed: `pm2 jlist` shows `ai-sales-mailer`'s script is `node_modules/.bin/tsx` run against `scripts/email-worker.ts` — **the mailer has no separate build step at all; it executes the TypeScript source tree directly, every restart.** There is no compiled artifact for it the way `.next` is for `ai-sales`. That means "rollback covers the mailer" reduces to one question: is the rollback worktree's *source* at the right commit? Confirmed: `diff -rq` between `releases/e09e60e-rollback/app` and the live `app/` directory (excluding `node_modules`, `.next`, `.env.local`, generated build caches) returns **zero source differences** — plus `releases/e09e60e-rollback/app/.next/` exists and is built, covering `ai-sales`. One worktree, both covered: the web app via its pre-built `.next`, the mailer via the plain source tree `tsx` reads directly.

## Deliverable 5 — preflight and post-deployment checklist

**Preflight (baseline captured now, re-check immediately before deploying):**

| App | pid | restarts | status |
|---|---|---|---|
| `ai-sales` | 1087455 | 84 | online |
| `ai-sales-mailer` | 964608 | 10 | online |
| `soley-b2b` | 317153 | 4 | online |
| `yiwu-wax` | 965 | 0 | online |
| `zhixin` | 976 | 0 | online |
| `soley-b2b-auto-blog` | 0 | 0 | stopped (unchanged baseline, expected) |
| `huanda-shop` | 1100953 | 17 | online |

- Current `kill_timeout` on both target apps: unset → PM2 default 1.6s (confirmed via `pm2 jlist`) — this is exactly why the restart commands above pass `--kill-timeout 65000` explicitly rather than relying on a prior setting.
- Queue state right now: `listDueRecipients()` against the real production repository returns **0** due recipients — no backlog waiting mid-send at this moment.
- No ecosystem config file exists for either app (confirmed: no `ecosystem*` file in the repo) — these run from PM2's own saved process list, which is why `pm2 save` after the restart matters: without it, a future host reboot's `pm2 resurrect` would restart `ai-sales-mailer` with the *old* 1.6s default again.

**Post-deployment:**
- `pm2 jlist` — `ai-sales` and `ai-sales-mailer` each show exactly **one** incremented restart count; every other app in the table above shows an **unchanged** pid, restart count, and status.
- `pm2 logs ai-sales-mailer --lines 50 --nostream` — expect a clean `[email-worker] stopped` immediately followed by `[email-worker] started`, not a gap or an abrupt restart with no `stopped` line (a missing `stopped` line is the signature of a hard `SIGKILL`, not the graceful path).
- Re-run the same due-recipient count check used in the preflight baseline — confirm it is still a sane number (not growing unboundedly, which would indicate the worker isn't actually claiming/sending).
- No new entries in whatever error-log mechanism is already in place for `ai-sales`/`ai-sales-mailer`.

## Deployment record — executed 2026-11-13

**Deployed commit: `849b724`.** Preflight baseline matched the prior session's exactly (all 7 PM2 apps, same pids/restarts/status). `ai-sales-mailer` was stopped gracefully (not force-killed): the 65000ms kill timeout was applied and confirmed retained by PM2 *before* stopping; the actual stop took 32.5 seconds, confirmed by checking the OS-level pid directly (`ps -p <pid>`), not just PM2's internal status — well inside the 65s grace period, with the preceding log and a 0-due-recipient queue check showing no evidence of a send in flight. Source was fast-forwarded (`e09e60e` → `849b724`), `.next` swapped atomically, `ai-sales` restarted, `ai-sales-mailer` started fresh on the new code, and `pm2 save` run so the 65s timeout survives a host reboot.

**Post-deployment verification (read-only against real production; no prospect emails sent, no historical records altered):**

| Check | Result |
|---|---|
| Web app healthy | HTTP 200 on `/login`, `ai-sales` online, exactly one restart increment (84→85) |
| Mailer healthy | `[email-worker] stopped` → `[email-worker] started` in the log, no error-log entries beyond the routine SQLite experimental-feature warning, `kill_timeout: 65000` confirmed retained after the stop/start cycle |
| Companies sort + filter | Live browser check: `country=KE` → 3 rows, all genuinely Kenya (verified cell-by-cell, not assumed); clicking "Fit" while filtered → URL `?country=KE&sort=fit&dir=desc`, filter param still present |
| Analytics untracked vs. zero | Live check: `Delivered — Not tracked yet`, `Bounces — Not tracked yet`, `Complaints — Not tracked yet` (all unchanged, as intended — this phase did not flip Bounces to tracked) sit clearly distinct from `Emails sent 3` and `Replies 9`, which are real measured numbers |
| Suppression reachable | Live check: Suppression List page loads, shows "0 addresses excluded in Soley B2B" — a real existing count, not an error; no new suppression created for this check |
| Unrelated PM2 apps unchanged | `soley-b2b`, `yiwu-wax`, `zhixin`, `soley-b2b-auto-blog`, `huanda-shop` — identical pid, restart count, and status before and after |

**Rollback location, unchanged and verified intact:** `releases/e09e60e-rollback/app` (source-parity-verified against `e09e60e`, `.next` built, `BUILD_ID` unchanged from before deployment) plus the swapped-out build kept locally at `.next.pre-849b724/` in the live directory as a faster first option.

## Remaining limitations, stated plainly

- The two accidental process terminations during the review phase are real incidents, not resolved by this document — see the corrected framing at the top of this page. `huanda-shop`'s user impact from that incident is genuinely unknown, not "probably fine."
- §6.2: the recorded-message guard **reduces** duplicate-send exposure for the window after a message is durably recorded — it does not, and cannot, guarantee exactly-once SMTP delivery. Two smaller windows remain genuinely open (mid-SMTP-call; the single-INSERT gap right after `adapter.send()` resolves), and are not closeable by this or any application-level guard without SMTP-side two-phase commit.
- §2's historical-bounce scan limitations (pattern-based, not exhaustive) stand unchanged from the first draft.
- §4's test-harness fix covers only the shared login helper — other individual stale assertions elsewhere in `smoke.spec.ts` were explicitly not audited.
- The `--kill-timeout 65000` figure is sized against the SMTP adapter's own configured timeouts, not a mathematically airtight bound against every conceivable network hang.

**Status: DEPLOYED and verified. Release closed.**
