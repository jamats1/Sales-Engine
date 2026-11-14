# Phase 2C — Suppression / Unsubscribe Safeguard Verification

**Date:** 2026-11-12
**Branch:** `verify/suppression-unsubscribe`, commit `e72232a`, created from production state `ad849f6`
**Status: NOT DEPLOYED.** Proposal only. Production untouched — still on `ad849f6`, confirmed healthy, `ai-sales` not restarted.
**Method:** every case verified against an in-memory SQLite database with no real network I/O. Email sending was mocked (`@/server/email/adapters`) — nothing here ever opened a real SMTP connection or touched production Supabase data. Auth/revalidate were mocked only so the real Server Action under test could be called outside a Next.js request; neither mock touches the logic being verified.

The analytics fix from Phase 2B (`4a3b622`) remains separately ready for your deployment approval — untouched by this work.

---

## Verdict (short version)

| Case | Verdict |
|---|---|
| 1. Unsubscribe blocks queued-before sends | **Verified — passes** |
| 2. Suppressed recipients blocked on every sending path | **Confirmed defect, found and fixed** (manual Inbox replies bypassed suppression) |
| 3. Repeated unsubscribe stays safe | **Verified — passes** |
| 4. Brand-boundary isolation | **Verified — passes** |
| 5. SMTP bounce via IMAP ingestion | **Confirmed defect — unresolved, flagged, not fixed** (misclassified as a reply; bounced address never suppressed) |

**What's safe to rely on:** the campaign-send path's suppression gate (`evaluateSend`), unsubscribe-link idempotency, and brand isolation are all real and working, with direct evidence below. Manual Inbox replies are now also safe, pending your approval to deploy the fix.

**What's still unsafe or unknown:** a real SMTP bounce that comes back through IMAP is not recognized as a bounce at all — it's recorded as a reply, and the bounced address is never suppressed. A future campaign could keep emailing a confirmed-dead address. This was found, not fixed — the right fix (teaching the reply classifier to recognize a DSN before it reaches AI classification) is a different, larger change than this phase's scope, and risks touching the Inbox/reply-classification code path you've asked me to leave alone pending your browser evidence.

**Next specific action:** decide whether to (a) approve deploying the two ready fixes (Analytics `4a3b622`, suppression `e72232a`) together, and (b) authorize a follow-up phase specifically for the bounce-misclassification gap (case 5) — that one will need to touch `sync.ts`'s classification path, which is adjacent to, but distinct from, the Inbox UI issue you've paused.

---

## Case 1 — Unsubscribe blocks subsequent sends, including already-queued messages

**Expected:** clicking one unsubscribe link should stop *all* future sends to that contact in that brand, not just the one campaign/recipient the link belonged to.

**Observed:** confirmed, via the real route. Set up one contact in two different active campaigns (Campaign A, Campaign B) in the same brand, both recipients "pending." Called the actual `/api/email/unsubscribe` route handler with Recipient A's real, HMAC-signed link — exactly what a real unsubscribe click does. Recipient A became `unsubscribed`. Recipient B — in the *other* campaign, never itself touched by the link, still `pending` the whole time — was then independently checked against `evaluateSend()` and blocked with reason `"suppressed"`.

**Evidence:** `tests/integration/suppression-verification.test.ts`, case 1, passing. The mechanism: `evaluateSend()` checks `isSuppressed(brandId, email)` at *send time*, for every recipient, not just the one that triggered the unsubscribe — so anything still queued for that email in that brand is caught the next time it's about to go out, regardless of when it was queued.

---

## Case 2 — Manually suppressed recipients cannot be sent to through any supported sending path

**Expected:** a manually suppressed address should be unreachable through every way this app can send an email.

**Observed, campaign-send path:** blocked correctly. `evaluateSend()` returns `"suppressed"` for a manually-suppressed recipient — this is the same existing, already-proven gate as case 1.

**Observed, manual-reply path — CONFIRMED DEFECT (now fixed):** `replyToThreadAction` (the "reply" button in the Inbox UI) had **no suppression check at all**. It resolved the reply target straight from the thread's last inbound message and called the mailbox adapter's `.send()` unconditionally. A contact who had unsubscribed, bounced, or been manually suppressed could still receive a reply if someone replied to their thread from the Inbox.

**Fix:** one `if (await repo.isSuppressed(ctx.brand.id, to))` check added immediately before the send attempt, returning an inline error instead — the same check `evaluateSend` already performs, applied to the one path that was missing it. 5 lines changed in `src/server/email-actions.ts`.

**Proved the fix is real:** reverted it, confirmed the test failed — specifically, `result.error` came back `null` (the send had silently succeeded) instead of a suppression error, and the mocked transport *was* called. Restored the fix, confirmed the test passed and the mocked transport was *not* called.

---

## Case 3 — Repeated unsubscribe requests stay safe

**Expected:** clicking an unsubscribe link more than once, or two different recipients clicking their own separate links for the same real address, should never create duplicate suppression rows or leave inconsistent recipient state.

**Observed:** both scenarios verified safe.
- The exact same unsubscribe link, replayed twice: second call still returns 200 (not an error), exactly one suppression row exists both before and after the replay, and the recipient's status is unchanged and consistent.
- Two different recipients (different campaigns) sharing the same real contact email, each visiting *their own* unsubscribe link: exactly one suppression row results (not two), and both recipients correctly end up `unsubscribed`.

**Evidence:** `tests/integration/suppression-verification.test.ts`, case 3 (both sub-tests), passing. Mechanism: `addSuppression()` checks for an existing row (same `brand_id` + email, case-insensitive) before inserting, and no-ops if one already exists — confirmed by reading `email-supabase.ts`'s implementation and by exercising it directly through the real route twice.

---

## Case 4 — Suppression respects brand boundaries

**Expected:** a suppression entry in one workspace should never block, or be visible to, another workspace.

**Observed:** confirmed, both at the raw-flag level and end-to-end. A suppression added under Soley is invisible to `isSuppressed(huandaId, ...)`. Beyond the raw flag: a real Huanda recipient, sharing the exact same email address as a Soley-suppressed contact, was independently run through `evaluateSend()` and came back `ok: true` — not blocked by the other brand's suppression entry.

**Evidence:** `tests/integration/suppression-verification.test.ts`, case 4, passing. This extends an existing, already-passing test in this project (`tests/integration/email-infrastructure.test.ts`, "keeps suppression records per workspace") with the end-to-end `evaluateSend` confirmation, not just the isolated flag check.

---

## Case 5 — SMTP bounce notifications through IMAP ingestion

**Expected to establish:** what actually happens when a bounce (delivery failure) comes back into the mailbox via IMAP, the same way a real reply would.

**Method:** constructed a representative DSN (delivery-status-notification) fixture — the shape a real bounce-generating mail system produces: `From: mailer-daemon@...`, subject `"Undelivered Mail Returned to Sender"`, body containing the standard `550 5.1.1 ... Recipient address rejected` bounce text, with `In-Reply-To`/`References` pointing at the real original outbound message (the common case for a bounce relayed back through the same mail system). Ran it through the actual `ingestInbound()` function — the real IMAP-ingestion code path, unmodified.

**Observed — three confirmed facts:**
1. **It is recorded as a reply.** `ingested: true`, and an `email_events` row of type `"replied"` is written — the same event type a genuine human reply produces. The Analytics "Replies" count (now accurately labeled as a real, tracked metric per Phase 2B) would be inflated by bounces, not just genuine replies.
2. **It stops the follow-up sequence.** The recipient's status becomes `"replied"`, `nextSendAt` is cleared — no further sequence steps will fire. (This particular side effect is arguably *desirable* — continuing to email a confirmed-bad address is pointless — but it happens for the wrong reason, mislabeled as "they replied.")
3. **The bounced address is never suppressed.** `isSuppressed(brandId, "bounced-target@...")` is `false` after ingestion. Nothing in `ingestInbound()` calls `addSuppression()` for any reason — the function has no concept of a bounce at all; it treats every inbound message as reply-candidate, full stop.

A second check confirmed a bounce with no reference headers at all (some mail systems don't preserve them) still ingests cleanly as an unlinked thread — it doesn't crash or behave unpredictably, it's just not tied to any specific recipient, so it doesn't stop a sequence or get miscounted as a reply in that case. The risk is specifically in the case where a bounce *does* carry References back to the original message, which is common.

**Evidence:** `tests/integration/suppression-verification.test.ts`, case 5 (both sub-tests), passing — i.e., confirming the *current* (undesirable) behavior, which is the point of a verification-only investigation.

**Why this is left unresolved, not fixed here:** fixing it means teaching `sync.ts`'s ingestion path to recognize a DSN *before* it reaches `classifyReply()` — real new logic (sniffing `From`/content-type/body shape for bounce indicators), not a one-line guard like case 2's fix. That's a reply-classification change, directly adjacent to the Inbox code you've asked me to leave investigation-only pending your browser evidence. I verified and documented the gap as instructed, without implementing a fix that could be seen as touching that paused area.

---

## Files changed (this phase)

| File | What changed |
|---|---|
| `src/server/email-actions.ts` | 5 lines added to `replyToThreadAction`: a suppression check before sending. |
| `tests/integration/suppression-verification.test.ts` | New file. All 5 cases above, 8 tests total, fully isolated (in-memory SQLite, mocked transport). |

## Verification results

| Check | Result |
|---|---|
| `npm run typecheck` | Clean |
| `npx vitest run` (full suite) | 334 passed, 0 failed, 55 skipped (live-Supabase-gated) |
| Live Supabase authorization & workspace-isolation tests (55 tests) | All 55 passed — unaffected, as expected |
| `next build` | Succeeds |
| Negative control (fix reverted, same test) | Fails exactly as expected — send proceeds with no suppression error |

All of the above ran in an isolated git worktree (since deleted) — never in the live-serving directory, never against production Supabase data.

## Rollback

Nothing deployed. To discard: `git branch -D verify/suppression-unsubscribe`. If deployed and needing to be undone: `git revert e72232a`, rebuild in an isolated directory, redeploy the same way prior fixes were.

---

## What I need from you

1. Approval to deploy the case-2 fix (`e72232a`) alongside, or separately from, the Analytics fix (`4a3b622`) already awaiting approval.
2. A decision on whether to open a dedicated follow-up for case 5 (bounce misclassification) — it's a real gap, but the right fix touches reply-classification logic adjacent to the paused Inbox area.

Settings and process cleanup remain closed. Inbox UI investigation remains paused pending your browser evidence — this phase's case 5 work was investigation of the bounce-*ingestion* path, not the Inbox *display* issue, so it did not require or touch anything paused.
