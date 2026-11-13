# Phase 2I — Inbound IMAP sync incident: root cause, fix, deployment

Status: **DEPLOYED and verified, 2026-11-13.**

## Summary

Both production mailboxes (`jama@soleyb2b.com`, `amber@huanda.shop`) stopped
ingesting any new inbound mail for roughly 11 hours (last successful
ingestion ~01:03 UTC; discovered ~11:45 UTC during the Phase 2H end-to-end
test). `mailbox.health` stayed `"ok"` throughout — a successful IMAP login
was never evidence that sync was keeping up, so the outage was silent.

Candidate deployed: `b9a5adb` (merge of `fix/imap-uid-sync` into
`release/phase2-final`, itself based on the already-deployed `849b724`).
Rollback checkpoint for this deploy: `849b724` (`releases/849b724-rollback/`,
built; the prior rollback checkpoint `e09e60e` is kept, not removed).

## Root cause (confirmed directly against the live IMAP server, not inferred)

`src/server/email/adapters.ts`'s `receiveSince()` called ImapFlow's
`client.search({ seen: false })` — no `{ uid: true }` option — which issues a
plain **sequence-number** `SEARCH`, not a `UID SEARCH`. Two compounding
problems, both demonstrated live against `imap.hostinger.com` (Dovecot) for
both mailboxes:

1. **The provider's sequence-number `SEARCH`/`STATUS` count goes stale.**
   A fresh connection's `STATUS INBOX (MESSAGES)` reported 61 messages for
   jama's mailbox while `UIDNEXT` was 91 — i.e. the server's own cached
   count hadn't caught up to real mail delivered minutes earlier. A `UID
   SEARCH ALL` on the same connection correctly returned every real UID up
   to 90; a sequence-number `SEARCH ALL` returned only the stale `1..61`.
   Same pattern on amber's mailbox (cached count 46 vs. real `UIDNEXT` 94).
2. **The code treated those sequence numbers as if they were UIDs** —
   comparing them against a cursor stored as a UID, and passing them
   straight into `UID FETCH`. This coincidentally worked as long as no
   message had ever been deleted from either mailbox (so sequence number
   happened to equal UID); once that stopped holding, the comparison became
   meaningless.

Neither problem is specific to one mailbox — both run through the same
adapter code and both showed the identical symptom.

## Fix (`src/server/email/adapters.ts`)

- `receiveSince()` now searches with `{ uid: true }` — a `UID SEARCH`, which
  is not subject to the stale sequence-number count — and tracks "new since
  last sync" purely by UID.
- The cursor format is now `"<uidValidity>:<lastUid>"`. A bare legacy
  numeric cursor is read as `lastUid` with no known prior validity. If the
  server's `UIDVALIDITY` ever changes (e.g. a mailbox rebuild), the cursor
  resets instead of comparing unrelated numbers — `getMessageByRfc`'s
  existing dedup guard (below) still protects against any re-ingestion that
  causes.
- No longer filters by `\Seen` at all. Previously, any message marked read
  by **any** means (a human's own mail client, as literally happened with
  the Phase 2H test reply) before our own sync ran would never be picked up
  — permanently, since the cursor only advanced past messages we processed.
- A UID that matches `SEARCH` but returns no envelope on `FETCH` (e.g.
  expunged in between) is skipped but the cursor still advances past it,
  instead of wedging sync behind it forever. Logged via `console.warn`
  (previously silent).
- `receiveSince` now reports `backlogRemaining` (new mail beyond the
  per-cycle 50-message cap); `syncMailboxes` persists it on the mailbox.

**Not changed:** the self-echo guard in `ingestInbound` (`fromAddress ===
mailbox.emailAddress` → silently not ingested), bounce/DSN handling, the
crash-recovery dedup guard, or anything about outbound sending. This was a
read path bug only.

## Health visibility (`mailboxes` page)

The stored `health` enum (`ok`/`degraded`/`error`/`untested`) is unchanged —
no CHECK-constraint migration. A **derived** `Sync` status (`Healthy` /
`Delayed` / `Degraded` / `Disconnected`) is computed at render time from
`lastSyncAt` age, `syncBacklog`, and `authStatus`/`health`
(`src/app/(app)/mailboxes/sync-status.ts`), so a mailbox that logs in fine
but stops making sync progress shows that, instead of a green badge.

## Schema change

`alter table email_mailboxes add column if not exists sync_backlog int not
null default 0;` (`supabase/migrations/0015_email_sync_backlog.sql`).
Additive only; applied directly via `SUPABASE_DB_URL` before the code
deploy; both existing rows defaulted to `0`. No existing column, constraint,
or row touched.

## Testing

- New: `tests/unit/imap-sync-cursor.test.ts` — 4 tests against a mocked
  `imapflow`, reproducing the exact stale-sequence-count behavior observed
  live: (1) finds new mail the stale count would hide, (2) resets cleanly on
  a `UIDVALIDITY` change, (3) advances past an unfetchable UID instead of
  wedging, (4) reports `backlogRemaining` when more than one cycle's worth
  is waiting.
- Negative control: all 4 tests fail against the pre-fix `adapters.ts`
  (verified via `git stash` of just that file), confirming they exercise
  the real bug rather than passing vacuously.
- Full suite: **343 passed, 55 skipped** (the skipped are `.supabase.test.ts`
  files requiring a live Supabase connection not available in this sandbox —
  same pre-existing skip pattern as every prior phase). Typecheck clean.
  Production build compiles.

## Deployment record — executed 2026-11-13, ~12:36–12:39 UTC

1. Preflight: production confirmed at expected baseline `849b724`; both
   mailboxes' real backlog sizes checked live (jama 26 candidate UIDs,
   amber 36 — both under the 50/cycle cap, so a full recovery in one cycle
   was expected); confirmed 0 pending recipients on the one active campaign
   (`EXTERNAL-REPLY-TEST`, pre-existing, untouched) — no in-flight send risk.
2. Applied the `sync_backlog` migration (authorized) — before the code
   deploy, so the new code's writes to that column never hit a missing
   column.
3. `ai-sales-mailer` stopped gracefully (confirmed OS-level process exit via
   `ps`; stop completed in under 1s — no in-flight work, consistent with the
   0-pending-recipients check).
4. Production fast-forwarded `849b724` → `b9a5adb`; `.next` swapped
   atomically (prior live build kept as `.next.pre-849b724-live` for instant
   rollback); `ai-sales` restarted, `ai-sales-mailer` started.
5. Unrelated PM2 apps' restart counts confirmed unchanged across the whole
   operation: `soley-b2b` 4, `yiwu-wax` 0, `zhixin` 0, `soley-b2b-auto-blog`
   0 (stopped, as before), `huanda-shop` **17 → 17**. `ai-sales` 85 → 86
   (the one expected restart). `ai-sales-mailer` stayed at 11 (a stop→start
   cycle doesn't increment PM2's restart counter, confirmed earlier this
   engagement).
6. The worker's own first sync cycle (it syncs once immediately on startup,
   then every 5 minutes) ran the fixed code within seconds of restart and
   drained both mailboxes' entire backlog in that single pass — see
   per-mailbox results below.
7. No email was sent during or after this deployment (confirmed: no `sent
   N email(s)` log line after the restart marker).

### Results — jama@soleyb2b.com

- Cursor: `60` (legacy, stuck) → `1784368634:90` (caught up to the real
  latest message).
- 18 inbound messages ingested in the recovery pass; 0 duplicate
  `rfcMessageId` rows found afterward (verified directly from the DB, not
  inferred from a log line).
- `syncBacklog`: 0. Derived Sync status: **Healthy**.
- Spot-checked two recovered messages directly in the Inbox UI (not just
  the DB) — subject and sender rendered correctly.
- The Phase 2H QA test thread still shows exactly 1 message (the original
  outbound) — confirms the self-echo guard is untouched by this fix; the
  self-mail reply question from that test remains open on its own terms,
  unrelated to this incident.

### Results — amber@huanda.shop

- Cursor: `46` (legacy, stuck) → `1789437698:93` (caught up).
- 35 inbound messages ingested in the recovery pass; 0 duplicate
  `rfcMessageId` rows found.
- `syncBacklog`: 0. Derived Sync status: **Healthy**.
- Spot-checked a recovered message directly in the Inbox UI — rendered
  correctly.

## Residual limitations

- The ~11h gap itself is not reconstructable beyond what Hostinger's IMAP
  server still had in the mailbox at check time — any message a sender's
  own system bounced/retried differently, or that Hostinger itself
  purged before this fix shipped, would not appear. Nothing observed
  suggests that happened, but it cannot be proven negative.
- The provider's stale sequence-count behavior itself (a Hostinger/Dovecot
  characteristic) is unconfirmed as to *why* it happens — worked around
  (UID search is unaffected by it), not diagnosed at the server-config
  level, which is outside this application's control anyway.
- This incident does not change anything about the pre-existing self-echo
  guard or the open question from the Phase 2H test (whether a genuinely
  external reply ingests correctly) — that still needs a different
  recipient address to test, per the user's own standing instruction not to
  disable the guard to force a pass.
