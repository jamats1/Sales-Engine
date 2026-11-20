# Phase 4 — Campaign lifecycle label: "Sending" vs "Listening for replies"

**Date:** 2026-11-20
**Branch:** `feature/campaign-lifecycle-label`
**Status: DEPLOYED** 2026-11-20, to production (`sales.huanda.shop`). **No migration** — no schema or stored-data change at all.

## What this closes

Master brief's suggested campaign lifecycle: `Draft → Discovery → Review → Approved → Scheduled → Sending → Listening → Completed / Paused / Stopped / Archived`. The real, working `campaign.status` enum (`draft, pending_approval, scheduled, active, paused, completed, cancelled, failed`) doesn't separately name "sending" vs. "listening" — both happen under the single `active` status.

## What this deliberately does NOT do, and why

`campaign.status` is read by 17 files across the app, including the campaign auto-pause safety net, send guards, and analytics. The actual *behavior* the brief wants (send, then keep listening for replies) already happens correctly under `active` — this was purely a naming/display gap, not a functional one. Rewriting the stored enum to add real new states would be a wide-blast-radius refactor of working, safety-relevant code for a cosmetic gain, and risked destabilizing the auto-pause logic in particular. Presented this tradeoff to the user directly; they chose the safe option.

## What changed instead

- **`src/server/email/lifecycle-label.ts`** (`computeLifecyclePhase`): a small pure function, computed — not stored. Given the real status and recipient counts, returns `"Sending"` (at least one recipient still has a sequence step pending), `"Listening for replies"` (every recipient has reached a terminal state, but the campaign hasn't been marked `completed`), or `null` (not active, or nothing ever sent — the plain status badge already says enough).
- **Campaigns list page and campaign detail page**: both now show this label as a small secondary badge next to the existing status badge, computed from one extra cheap `listCampaignRecipients` count query (only for campaigns that are actually `active` — zero extra cost for everything else).

Nothing about `campaign.status` itself, or anything that reads it, changed in any way.

## Testing

- `tests/unit/lifecycle-label.test.ts` (4 new tests): null for every non-active status; null for an active campaign with zero recipients; "Sending" whenever at least one recipient is still pending; "Listening for replies" once every recipient has reached a terminal state.
- Full suite: 478/478 passing. `npm run typecheck` and `npm run build` both clean.
- Real browser verification: seeded two real active campaigns — one with a recipient still pending, one with its only recipient already marked `sent` — and confirmed the campaigns list correctly shows "Sending" on the first and "Listening for replies" on the second, both alongside the unchanged "active" status badge.

## Deployment record

No migration. Deployed via the usual candidate-worktree flow: merged into `feature/ai-sales-rebrand-deployment`, built+typechecked+tested a fresh candidate (478/478, clean), atomic `.next` swap (old build kept as `app/.next.pre-campaign-lifecycle-label-live`), restarted only `ai-sales` (105 → 106 restarts) — `ai-sales-mailer` correctly left untouched. Confirmed `https://sales.huanda.shop/login` returns HTTP 200, no new errors. `soley-b2b`, `huanda-shop`, `yiwu-wax`, `zhixin` untouched. `pm2 save` run after.
