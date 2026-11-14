# Phase 4G — Don't permanently suppress on a transient provider bounce

**Date:** 2026-11-14
**Deployed commit:** merge of `feature/phase4-bounce-webhook-hardening` into the deployment branch.
**Status: DEPLOYED and verified, 2026-11-14.** No migration needed. `ai-sales` restarted (94→95, new pid 1522692); `ai-sales-mailer` left untouched (no code it runs changed) and stayed at pid 1460284/restarts=15. Every other PM2 process unchanged. `curl` to the live login page returned HTTP 200, `.next/BUILD_ID` matched the new build (`QxnZShWzX7lwhKdQbIMEH`), and the error log showed nothing beyond the routine SQLite experimental-feature notice.

## What this closes

Item #9 ("bounce detection pattern-matching hardening"). A research pass found the detection path actually running in production today (real-mailbox DSN parsing via IMAP, `bounce.ts`/`sync.ts`) is solid — well-tested, deliberately conservative. The real gap was in a *different*, currently-dormant path: the provider-webhook route (`/api/email/webhooks/[provider]`) for SES/SendGrid/Mailgun/Resend, which treated every single "bounce" event as permanent and suppressed the address forever — a transient failure (mailbox full, greylisting, a brief DNS hiccup) would permanently block an address that might have delivered fine on retry.

Neither of your real mailboxes uses any of these providers today (both are plain SMTP), so this bug has never actually fired in production — but it was a landmine waiting for the day a provider like SendGrid or SES gets turned on.

## What changed

- SES and Resend: now check the provider's own bounce-type field (`bounceType`/`bounce.type`: "Permanent"/"Transient"/"Undetermined") and only suppress on an explicit "Permanent". Anything else is still logged (nothing is lost — `logWebhookEvent` records every event regardless) but not acted on.
- SendGrid: confirmed, against current docs, that no classification fix was needed here — SendGrid's own event names already separate "bounce" (permanent) from "blocked" (temporary, already excluded). Fixed a wrong code comment that claimed SendGrid signs with RSA (it's actually ECDSA) so a future attempt to finish that signature check starts from the right assumption.
- Mailgun: deliberately untouched. Its handling still targets Mailgun's **legacy, pre-2017** webhook format. Mailgun's current format wraps everything differently (`signature` + nested `event-data`, event always named `"failed"` plus a `severity` field) — a bigger rewrite than this pass covers, flagged in a code comment for its own dedicated fix if Mailgun is ever actually adopted.

## A separate bug found, not fixed (out of scope)

While writing the new tests, found that the SES path checks a lowercase `message` field, but real AWS SNS notifications send it capitalized as `Message` — so SES envelope-unwrapping may not work on real traffic at all, independent of this fix. No real mailbox uses SES today, so this is low urgency; left alone deliberately rather than scope-creeping this pass. Worth a decision (and its own fix) if SES is ever actually turned on.

## Testing

This route had **zero** test coverage before this change. Added 7 tests: Resend Permanent (suppresses) / Transient (doesn't) / Undetermined (doesn't — fails safe when unsure), SES Permanent (suppresses) / Transient (doesn't), SES complaint (always suppresses — no "soft complaint" concept), and an unsigned/unverified event (never actioned regardless of bounce type, confirming the existing signature-gate still works). Full suite 394/394 passing, zero regressions.

## Deployment note for when approved

Touches only the webhook route, served by `ai-sales` — `ai-sales-mailer` does not need restarting. No schema/migration change. Since no live mailbox currently sends traffic through this route, there is nothing to verify "in the wild" post-deploy beyond the normal HTTP 200 / BUILD_ID / error-log checks.
