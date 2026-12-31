# Phase R0 — Vercel-only read-only sending gate

**Date:** 2026-12-31
**Context:** The recovered AI Sales OS is now deployed at
`https://sales.huanda.shop` from branch `feature/ai-sales-rebrand-deployment`
while the Hostinger VPS remains expired/suspended. The Vercel web app can read
the live Supabase data and render the inbox, but there is no worker host for
mail sync, campaign scheduling, discovery, or Chatwoot yet.

## Problem

The inbox's manual Reply/Forward actions and the campaigns' Send now/Launch
actions call SMTP directly from Next.js server actions. They do not depend on
the standalone email worker. Leaving them enabled in a Vercel-only deployment
would allow outbound email even though the user chose read-only operation until
a host is restored.

## Change

- Added the server-only `OUTBOUND_SENDING_ENABLED` switch (`app/src/env.ts`,
  default `true` for local development and tests).
- Added `app/src/server/email/outbound-mode.ts` with the shared check and user
  message.
- Server actions now refuse outbound work when the switch is off:
  - `replyToThreadAction`
  - `forwardMessageAction`
  - `sendNowAction`
  - `setCampaignStatusAction` when the target status is `active`
- The authenticated app shell shows a "Vercel-only recovery mode" banner.
- The Inbox hides Reply and Forward controls and explains why.
- Campaigns hide Launch and Send now controls while still allowing Pause and
  Cancel for an already-active campaign.
- Local, non-sending behavior remains available: reading threads, attachments,
  notes, star/archive, and local metadata edits.
- `.env.example` documents the switch.
- Added `app/tests/unit/outbound-mode.test.ts` for the default, disabled, and
  server-action rejection cases.

## Explicitly out of scope

- The standalone `email-worker.ts` process is not gated by this switch. It is
  not deployed on Vercel. The worker host must independently confirm outbound
  readiness before starting it.
- No campaign status, mailbox state, recipient state, or suppression data was
  changed as part of this deployment.
- Existing API routes (auth, export, unsubscribe, attachments, webhooks) are
  unchanged. Unauthenticated `/api/export/companies` returns 401.

## Production configuration

Set `OUTBOUND_SENDING_ENABLED=false` in the Vercel project's production,
preview, and development environments for the duration of Vercel-only
operation. When a worker host is restored and outbound is approved again, set it
to `true` (or remove it) and redeploy.

## Verification

- `tsc --noEmit` passes.
- ESLint on the changed files passes.
- Vitest could not be executed in this Windows sandbox (esbuild child process
  `EPERM`); the production Vercel build and live smoke test are the final build
  and runtime checks.
- After deployment: verify the banner, absence of Reply/Forward/Send now/Launch
  controls in the UI, and that a direct server-action call is rejected. Then
  confirm that read pages still return 200 and login still works.
