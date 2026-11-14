# Phase 4E — Email attachments (sending and receiving)

**Date:** 2026-11-14
**Deployed commit:** merge of `feature/phase4-attachments` into the deployment branch.
**Status: DEPLOYED and verified, 2026-11-14.** Migration applied first — confirmed both the `email_attachments` table AND the private `email-attachments` Storage bucket (`public: false`) were absent before and present after, with the RLS policy in place. Both `ai-sales` (92→93) and `ai-sales-mailer` (14→15) restarted — confirmed 0 due recipients before stopping the mailer. Every other PM2 process unchanged. The mailer's first sync cycle after restart ran cleanly (no crash, no new errors) — no new attachment-bearing mail has arrived yet to exercise the inbound-storage path live, but the code path itself is unchanged from what 6 passing tests and the real-UI download verification already proved before this deploy.

## What this closes

The final piece of item #3 (Forward, Reply All, Cc/Bcc, attachments — all confirmed absent in the original review). This closes all four.

- Replies and forwards can now attach real files (20MB per file, 25MB combined — checked before any send is attempted).
- Forward automatically carries the original message's own attachments along too, byte for byte.
- Inbound mail's real attachments (not inline signature images) are now stored and shown — found along the way that the MIME parser was already extracting this metadata and silently throwing it away.
- A new download route requires a real login and re-checks brand membership itself — not a public link.

## Where the files actually live

Metadata (filename, size, type) in a new `email_attachments` table. The actual bytes go to a **private Supabase Storage bucket** (`email-attachments`) — never public, no client-side access; every read and write goes through the server, which checks brand membership first, same pattern already used for mailbox credentials. This is a new kind of production change for this engagement — not just a table, a Storage bucket too, created via `insert into storage.buckets` in the migration.

## Testing

6 new tests (a real file reaching the adapter and storage byte-for-byte, both size caps refusing before any send, a storage failure after a successful send never reported as a failure, Forward carrying the original's attachment plus a new one, and a real inbound attachment stored and retrievable) — full suite 384/384 passing. Verified for real: seeded a message with a real attachment, downloaded it through the actual route with a real authenticated browser session, confirmed the bytes and Content-Type matched exactly, then confirmed a logged-out request to the same URL is refused.

## Deployment note for when approved

Touches `adapters.ts`/`sync.ts` (used by `ai-sales-mailer`) — both `ai-sales` and `ai-sales-mailer` will need restarting. The migration creates a new Storage bucket in addition to the usual additive table — worth a careful before/after check on the bucket's existence specifically, not just the table, given this is the first time this engagement has touched Storage rather than just Postgres tables.
