# Phase 4D — Cc/Bcc, Reply All, Forward

**Date:** 2026-11-14
**Deployed commit:** merge of `feature/phase4-email-features` into the deployment branch.
**Status: DEPLOYED and verified, 2026-11-14.** Additive migration applied first (confirmed absent before, present after — all 114 existing messages correctly defaulted to empty Cc/Bcc). Both `ai-sales` (91→92) and `ai-sales-mailer` (13→14) restarted — confirmed 0 due recipients before stopping the mailer. Every other PM2 process unchanged. No new errors since restart.

## What this closes

Three of the four pieces of item #3 (Forward, Reply All, Cc/Bcc, attachments — all confirmed absent in the original review). Attachments are a separate follow-up (Phase 4E) — different infrastructure needs.

- Cc/Bcc on replies, wired into all 7 provider adapters (only `smtp` is actually used in production; the rest were dormant scaffolding, now also correct).
- A real gap found along the way: inbound Cc was already being parsed by the MIME library but silently thrown away before storage — needed for Reply All to work, now flows through.
- Reply All computes who else was on the original message (To+Cc, minus the primary sender and our own mailbox) — not a guess.
- A suppressed Cc/Bcc address is dropped silently (send still goes to everyone else), reported back so nobody's left wondering why someone didn't get it. The existing `to`-suppression check is untouched.
- Forward always starts a new conversation (no threading onto the original), reuses an existing thread with the new recipient if one exists.

## Testing

5 new tests (Cc/Bcc reaching the adapter and the stored message, Reply All's exact computed set, suppressed-address filtering, Forward's new-thread/no-threading/reuse behavior) — full suite 378/378 passing. Verified for real through the UI against a seeded multi-recipient conversation: Cc displayed, Reply-All checkbox correctly disabling the manual Cc field, Forward expanding, and a real send attempt against an intentionally-unreachable SMTP host failing gracefully with the existing error message — no crash.

## Deployment note for when approved

Touches `adapters.ts`/`send.ts`/`sync.ts` (used by `ai-sales-mailer`) — both `ai-sales` and `ai-sales-mailer` will need restarting. Migration (`0018_cc_bcc.sql`) is additive — two new columns, default empty, nothing existing touched.
