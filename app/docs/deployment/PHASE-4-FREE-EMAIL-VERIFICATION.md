# Phase 4 — Free email verification + send-time protection (stage 4)

**Date:** 2026-11-19
**Branch:** `feature/free-email-verification`
**Status: DEPLOYED and verified, 2026-11-19.** Migration applied to production first, verified before/after (the `free_verify` row now exists, enabled; every other `provider_settings` row untouched). `ai-sales` restarted (102→103, new pid 2210408); `ai-sales-mailer` restarted (18→19, new pid 2210471, 65s kill-timeout) — its own startup log confirms the new code is live. HTTP 200, BUILD_ID confirmed, no new errors. The four unrelated PM2 processes were untouched.

Caught and fixed a real bug before this deployed: the full combined-candidate typecheck (merging this with everything else already live) caught that `tests/integration/send-time-verification.test.ts` called `getContactById`, a *private* method on `SqliteRepository` — this worktree's own earlier, isolated typecheck run had somehow not caught it (likely a stale incremental build-info cache). Fixed by switching to the already-public `getContactBrief`. A reminder that an isolated worktree's typecheck isn't the final word — the full merged-candidate check is.

## What this closes

Two real gaps found in the earlier 7-stage pipeline audit: (1) the only working email verification was Hunter.io, a paid provider with no API key configured in this install, so verification was completely inert; (2) even when verification worked, nothing stopped an unverified address from actually being emailed — the send gate had no check for it at all. User asked specifically for a free option instead of a paid one ("no free email verifier on github or something").

## What changed

**New free provider** (`src/server/contacts/providers/free-verify.ts`), no API key, no cost, enabled by default:
- `mailchecker` — an actively-maintained, large disposable/throwaway-domain blocklist. Used instead of the stale one `deep-email-validator` bundles internally (`disposable-email-domains`, last published 2022, maintainer-abandoned per its own README).
- `deep-email-validator` for syntax, common-typo ("gmial.com"), and a real DNS MX-record lookup (the domain actually has mail servers).
- Deliberately **no live SMTP probe**. That technique is unreliable for the biggest providers (Gmail/Outlook/Yahoo either refuse to answer honestly or always say yes — "catch-all"), is slow, and risks the sending IP getting rate-limited or flagged if done without careful pacing — a real deliverability risk, the opposite of this feature's purpose.
- Because there's no SMTP probe, it only ever returns **`invalid`** (a real, confirmed problem) or **`accept_all`** (real checks passed, but the specific mailbox's existence isn't confirmed) — never **`verified`**, which would overstate what was actually checked. Hunter remains available as an optional, still-paid upgrade if an admin ever adds a key — it's tried first (it can return a genuine SMTP-backed "verified"), with the free check as the always-available fallback.

**Send-time protection** (`src/server/email/send.ts`): the real second half of "turning it on properly." The first time (and only the first time — the result persists) a contact who was never checked is about to actually be emailed, `sendCampaignStep` runs the free check. A confirmed-bad address (disposable, malformed, no mail servers) is skipped instead of sent to — sending to a known-dead address is exactly what damages sender reputation. A check that fails to resolve (e.g. a DNS timeout) fails **open** — an inconclusive check is never treated as evidence of badness. This only activates for a contact whose `emailStatus` is explicitly passed as "unknown"/"found"/"generated" by the caller; both real send paths (`scripts/email-worker.ts`, `sendNowAction`) now pass it.

**Contacts page**: the "Verify" button now shows whenever free verification is enabled (no longer gated on Hunter + a paid key).

## Testing

- `tests/unit/free-verify.test.ts` (8 tests, real DNS/network calls — not mocked): needs no config; a known disposable domain → invalid; a malformed address → invalid; a domain with no real mail servers → invalid; a real domain (gmail.com) → accept_all; never returns "verified" for any input; case/whitespace insensitive.
- `tests/integration/send-time-verification.test.ts` (4 new tests, real DNS calls + a mocked SMTP adapter): a never-checked contact with a disposable address is skipped — the adapter is never called, and the contact's status is cached as "invalid"; a never-checked contact with a real address sends normally and gets cached as "accept_all"; an already-checked contact is never re-verified; a caller that omits `emailStatus` entirely (e.g. an older test fixture) keeps today's unverified behavior exactly — no surprise DNS lookup for callers that weren't updated.
- Full suite: 455/455 passing. `npm run typecheck` and `npm run build` both clean.
- Real browser verification: seeded one contact with a real Gmail-style address and one with a known disposable domain, logged in, clicked the real "Verify" button on each — confirmed the disposable address shows "invalid" (red badge) and the real one shows "accept_all" (amber badge, honestly not claiming full verification), both over real network calls, no mocks.

## Deployment note for when approved

**Needs one migration first** — a single `provider_settings` row (`free_verify`, enabled by default), no schema/table change:

```sql
insert into provider_settings (provider, label, kind, cost_tier, enabled, cost_per_call_cents, priority, notes) values
  ('free_verify', 'Free email verification (MX + disposable check)', 'verification', 'free', true, 0, 10, 'No API key needed...')
on conflict (provider) do nothing;
```

(Full text in `supabase/migrations/0020_free_email_verification.sql`, mirroring `migrations-sqlite.ts` version `0017_free_email_verification`.)

Touches both `ai-sales` (Contacts page, the verify action) and `ai-sales-mailer` (the new send-time check runs inside `sendCampaignStep`, used by the worker's send loop) — both need restarting, mailer with its usual `--kill-timeout 65000`. Two new npm packages (`deep-email-validator`, `mailchecker`) — same as the ui-sdk deploy, remember to run `npm install` in both the final build candidate and directly in the live `app/` directory, since the packages only exist in this feature's own isolated worktree's `node_modules` today.
