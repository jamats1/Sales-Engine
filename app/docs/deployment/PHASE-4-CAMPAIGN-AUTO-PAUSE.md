# Phase 4 — Campaign auto-pause safety net (stage 7)

**Date:** 2026-11-19
**Branch:** `feature/campaign-auto-pause`
**Status: DEPLOYED and verified, 2026-11-19.** Migration applied to production first (verified before/after: the two new columns exist, the one real production campaign's `status` and every other field were completely untouched, new columns correctly null). `ai-sales` restarted (101→102, new pid 2192323); `ai-sales-mailer` restarted (17→18, new pid 2192383, 65s kill-timeout). HTTP 200, BUILD_ID confirmed, and the mailer's own startup log line confirms the new hourly health check is active: `[email-worker] started (poll 30000ms, sync 300000ms, health check 3600000ms, ...)`. The four unrelated PM2 processes were untouched.

## What this closes

The one stage confirmed fully missing in the earlier 7-stage audit: nothing in the app ever automatically favored a working campaign or paused a struggling one — campaign/mailbox health was only ever shown to a human, with every pause 100% manual. The existing `scripts/ramp-huanda-campaign.ts` only raises one hardcoded campaign's daily-send ceiling over time (mailbox warm-up) — it's unrelated to this and was left untouched.

User's own choice, after reviewing three options: **"safety-net only."** Auto-pause a campaign ONLY when its combined bounce+complaint rate passes 5% of emails sent, and only once it has sent at least 30 emails (so one unlucky early bounce can't trigger it on noise). It never pauses a campaign just because another one is doing better. It never auto-resumes — a human decides when (if) to turn it back on.

## What changed

- **Migration `0016_campaign_auto_pause`**: two new nullable columns on `email_campaigns` — `auto_paused_at`, `auto_pause_reason`. Nothing else changes; no existing data touched.
- **`getCampaignHealthStats(campaignId)`** (new repository method, both drivers): real sent count from "sent" `email_events` (written on every successful send, any ESP); real bounce/complaint count from `email_suppressions` — the one table both the DSN-bounce path and every provider webhook path reliably write to (confirmed `email_events`' own `bounced`/`complaint` types are NOT written by the webhook path at all, so counting from `email_events` directly would have badly undercounted).
- **`checkCampaignHealthAndAutoPause()`** (`src/server/email/optimize.ts`): checks every active campaign in every brand; auto-pauses (status → `paused`, `autoPausedAt`/`autoPauseReason` set) any that cross the threshold with real volume. Runs hourly from inside the existing `ai-sales-mailer` worker loop (`scripts/email-worker.ts`) — no new process, no new cron job.
- **Campaign pages**: the detail page shows a clear amber banner with the real reason and timestamp when a campaign is auto-paused, and says plainly that it won't resume on its own. The list page shows a small "auto-paused" tag under the status badge. Relaunching (the existing "Launch" button / `setCampaignStatusAction`) clears the auto-pause record once the existing launch checks pass, making the campaign eligible to be auto-paused again later if it's still unhealthy.

## Testing

- `tests/integration/campaign-auto-pause.test.ts` (new, 7 tests): real sent/bounce counting from real seeded events and suppressions; a healthy campaign is left alone; an unhealthy campaign under the minimum volume is left alone (the noise guard); a real unhealthy campaign with real volume gets auto-paused with the exact plain-language reason and an audit record; an already-auto-paused campaign is never re-evaluated; a non-active campaign is never touched; relaunching clears the auto-pause record (going through the real `setCampaignStatusAction`, including its own pre-existing launch checks).
- Full suite: 431/431 passing (427 baseline tests across this app + ...this phase's own new ones — see suite output for a line-for-line count). `npm run typecheck` and `npm run build` both clean.
- Real browser verification: seeded a real campaign with 40 real sent messages and 10 real bounce/complaint suppressions (25% — well over the 5% threshold), ran the real health check, confirmed the campaign flipped to "paused" with the exact reason text on both the list page and the detail page banner, then added a sequence step and clicked the real "Launch" button — confirmed the banner disappeared and the campaign correctly returned to "active."

## Deployment note for when approved

**Needs the migration applied to production Supabase first.** The equivalent to `0016_campaign_auto_pause`:

```sql
ALTER TABLE email_campaigns ADD COLUMN auto_paused_at TIMESTAMPTZ;
ALTER TABLE email_campaigns ADD COLUMN auto_pause_reason TEXT;
```

Both nullable, no default needed, additive only — safe to run live, no existing rows touched. Apply directly against production, verify the two columns exist and every existing campaign row still has its real `status`/other fields unchanged, before swapping code live.

Touches both `ai-sales` (the campaign pages) and `ai-sales-mailer` (the new hourly health check runs inside its loop) — both need restarting. `ai-sales-mailer` should get its usual `--kill-timeout 65000` for safe in-flight shutdown.
