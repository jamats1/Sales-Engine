# Phase 2E — IMAP Bounce Detection Fix (for review — NOT deployed)

**Date:** 2026-11-12
**Branch:** `fix/imap-bounce-detection`, commit `076f87f`, based on currently-deployed `e09e60e`
**Status: NOT DEPLOYED.** This phase is explicitly review-only, per your instruction. Production untouched.

---

## What this fixes

The confirmed defect from Phase 2C: a real SMTP bounce (delivery-status notification) that references the original outbound message was recorded as a human reply (`type: "replied"`), stopped the follow-up sequence (right outcome, wrong reason), and never suppressed the bounced address — a future campaign could keep emailing a confirmed-dead address.

## Design

**1. Recognizing structured DSNs (requirement 1).** Detection is based on the RFC 3464 `message/delivery-status` MIME part, not the subject line or free body text. One real wrinkle found by direct testing (not assumed): `mailparser` only exposes that part as its own attachment when the sending MTA set an explicit `Content-Disposition` header — real-world bounces typically don't. Added a fallback that parses the raw MIME boundary directly, using the boundary `mailparser` already reports from the top-level `multipart/report; report-type=delivery-status` header. Both paths are covered by tests using real raw MIME fixtures run through the actual parser — not pre-flattened mock objects.

**2. Kept out of reply counts and reply-triggered workflows (requirement 2).** A confirmed DSN (`action` is `"failed"` or `"delayed"`) never reaches `classifyReply()`, never writes a `"replied"` event, never transitions a recipient to `"replied"`. Verified directly: the Replies count is unchanged after ingesting a bounce, and the recipient's status is `"bounced"`, never `"replied"`.

**3. Permanent vs. temporary (requirement 3).** The DSN's own `Status:` field (e.g. `5.1.1` vs `4.2.2`) is the authority — `5.x.x` is treated as permanent, `4.x.x` as temporary. Only a permanent failure suppresses or stops the recipient; a temporary one is logged for visibility and nothing else, since the next attempt might still succeed.

**4. Matching to a real outbound message and brand before suppressing (requirement 4) — the part most worth getting right.** The bounce's own `In-Reply-To`/`References` headers are checked against our own `email_messages` table (the same mechanism normal reply-threading already uses), never the DSN's self-reported `Final-Recipient` field. The address actually suppressed is the one **we** recorded sending to. Proved this matters with a specific test where the DSN's claimed address and our real recipient deliberately disagree — suppression follows our record, not the claim — and confirmed by negative control that trusting the claim instead would make that exact test fail. An unmatched bounce (no corresponding outbound message found) suppresses nothing, regardless of what its body or Final-Recipient field claims.

**5. Duplicates, malformed notifications, ordinary replies (requirement 5).** Covered by dedicated tests (see below). A malformed delivery-status part — claims the MIME type, content doesn't parse into a recognized `Action:` — falls back to ordinary handling rather than crashing or guessing. An ordinary human reply has no DSN part at all and is completely unaffected.

## Files changed

| File | What changed |
|---|---|
| `src/server/email/mime-parser.ts` | New `deliveryStatusText` field on `ParsedEmail`; extraction tries the attachment path first, falls back to direct boundary parsing. |
| `src/server/email/bounce.ts` | **New.** `parseDeliveryStatus()` — pure, conservative parsing of the structured Action/Status/Final-Recipient fields. Null on anything unparsable. |
| `src/server/email/adapters.ts` | `NormalizedInbound` gains a `dsn` field, populated from the two pieces above inside `receiveSince()`. Pure structural fact — no suppression decision made here, consistent with "adapters are pure transport." |
| `src/server/email/sync.ts` | New `resolveOutboundForBounce()` (trusted header-based matching) and `ingestBounce()` (the decision logic above). `ingestInbound()` branches to it when `msg.dsn?.action` is `"failed"` or `"delayed"`; otherwise completely unchanged — zero behavior change for non-DSN messages. |
| `tests/integration/bounce-detection.test.ts` | **New.** 11 tests, detailed below. |

## Regression coverage (11 tests, all using real raw MIME fixtures)

| Test | Confirms |
|---|---|
| DSN recognized via its structured part | Detection works on a well-formed fixture |
| Human reply has no DSN part | No false positives on ordinary mail |
| Matched permanent bounce: no reply event/classification | Requirement 2 |
| Permanent failure suppresses + stops recipient | Requirement 3 (permanent side) |
| Temporary failure does NOT suppress, does NOT stop | Requirement 3 (temporary side) |
| Unmatched bounce suppresses nothing | Requirement 4 (no guessing without a match) |
| Suppression uses our record, not the DSN's claim | Requirement 4 (the critical trust boundary) — confirmed via negative control |
| Cross-brand isolation | Requirement 4 (correct brand) |
| Duplicate ingestion is a safe no-op | Requirement 5 |
| Malformed delivery-status part falls back safely | Requirement 5 |
| Ordinary human reply completely unaffected | Requirement 5 + zero regression |

**Proved the core trust-boundary test is real, not just passing by construction:** temporarily changed the code to trust the DSN's self-reported address instead of our own record, reran — that one test failed exactly as expected, confirming it would catch this specific class of regression. Reverted immediately.

## Verification results

| Check | Result |
|---|---|
| `npm run typecheck` | Clean |
| `npm run build` | Succeeds |
| `npx vitest run` (full suite) | 348 passed, 0 failed, 55 skipped |
| Existing `email-infrastructure.test.ts` (normal reply-threading, unmodified) | Still 10/10 passing — confirms zero regression to ordinary reply handling |
| Live Supabase authorization & workspace-isolation (55 tests) | All 55 passed |
| Negative control (trust the DSN's claim instead of our record) | The one test guarding exactly that fails as expected |

All testing ran in an isolated git worktree (since deleted) — nothing built or tested in the live-serving directory.

## Historical data — checked, no correction found needed

Per your instruction not to rewrite historical production data, and to report any needed correction separately: ran a read-only scan of real production `email_messages` for inbound rows with a bounce-like sender (`mailer-daemon`, `postmaster`, `mail-daemon`) or subject (`undelivered`, `delivery status notification`, `returned to sender`).

**Result: zero matches.** No historical message in production currently fits the pattern this fix would have handled differently. No correction appears needed. (This is a pattern-based scan, not a certainty — if real bounces arrived through a sender/subject shape this search didn't anticipate, they wouldn't surface here; flagging that limit rather than overstating the result.)

## A note for whoever reviews the Analytics KPI next

Once this ships, the "Bounces" KPI on `/analytics` (currently hardcoded to show `"—" / "Not tracked yet"`, per Phase 2B, because nothing wrote a `"bounced"` event before this fix) will start receiving real data for permanent, matched bounces. That KPI's `tracked: false` for Bounces would need to flip to `tracked: true` in a follow-up — not done here, since Phase 2B is already deployed and separate, and this phase was scoped to detection, not to revisiting an already-shipped, unrelated page.

## Deployment requirements, for your review

This is **not deployed**. If and when you approve it:
1. Build in an isolated directory (same procedure as the prior three deployments).
2. Full suite + live Supabase tests, same as above, re-run against the exact commit being deployed.
3. Deploy via the same atomic `.next` swap + `pm2 restart ai-sales` procedure — this change touches only `src/server/email/*`, used by both the campaign-send worker and `ingestInbound()`'s IMAP sync path, so **`ai-sales-mailer` would need to restart too** (unlike the prior three fixes, which only affected request-handling code `ai-sales` serves). This is the one deployment-requirements difference worth flagging now, before you decide.
4. No database migration needed — reuses existing `bounced` event type, existing recipient `status` values, existing suppression mechanism, and the existing `automated_response` classification value.
5. Recommend watching the first real IMAP sync cycle after deploy (via `ai-sales-mailer`'s logs) for any mailbox whose DSNs don't match this MTA-agnostic parsing — the fallback behavior (treat as ordinary mail) is safe either way, but worth confirming in practice.

## Rollback

Nothing deployed. To discard: `git branch -D fix/imap-bounce-detection`. If deployed later and needing to be undone: `git revert 076f87f`, rebuild, redeploy — restart both `ai-sales` and `ai-sales-mailer` for a clean rollback given point 3 above.
