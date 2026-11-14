# Phase 4I — Weekly health-gated ramp-up for Huanda's first real campaign

**Date:** 2026-11-14
**Status: LIVE.** This is operational tooling (a server crontab entry + script), not an app code deploy — nothing to build/restart, no PM2 process involved.

## What this is

The user wanted to start Huanda's first real campaign at a conservative daily send limit and ramp it up toward 150/day over time, without having to remember to do it by hand, but *not* as a blind calendar bump — only increase if real send health (bounce + unsubscribe rate) stays low.

## Why not the obvious scheduling tools

Two scheduling mechanisms were tried and ruled out first:
- **The `schedule` skill (cloud routine):** runs in Anthropic's cloud infrastructure with no access to this machine's files or env vars. The job needs the real production Supabase database password - putting that into a cloud-hosted routine config means handing a real production secret to an outside service. Not acceptable; aborted before creating anything.
- **`CronCreate` (session-scoped cron):** explicitly session-only ("gone when this Claude session ends") and auto-expires after 7 days regardless. Useless for a 4-week ramp.

## What was actually built

`app/scripts/ramp-huanda-campaign.ts` - a plain standalone script, same pattern as this app's other one-off ops scripts (direct DB queries via `pg`, reuses the real `getAdapter`/`decryptSecrets` mailbox-sending code already proven in production - no new send path). Scheduled via the server's own **system crontab** (not PM2, not this session) - `7 9 * * 1`, every Monday ~9am UTC, logging to `/var/log/huanda-campaign-ramp.log`.

Each run:
1. Counts real send/reply/bounce events for this campaign since the last run (for the weekly number) and all-time (for the health decision - more statistically stable than one week's small numbers).
2. Requires at least 5 real sends before trusting the bounce rate at all - zero sends is "no evidence," not "healthy," so the ramp never advances on silence.
3. If bounce+unsubscribe rate is ≤3% of cumulative sends, advances `email_campaigns.daily_limit` to the next step: 30 → 50 → 80 → 120 → 150, then stops. Otherwise holds at the current step.
4. If the stored limit isn't one of those five values (someone changed it by hand), the script holds and says so rather than guessing.
5. Sends a real plain-language status email to jamatab77@gmail.com through amber@huanda.shop every run, either way - current limit, this week's and all-time sent/replied/bounced/unsubscribed, and why it did or didn't increase.

## Known limitation, by design

This campaign has only 15 real contacts. Once the limit exceeds the remaining un-sent contacts, raising it further has no effect - there's nobody left to email. The script's status email says so explicitly whenever that's the case, so it's never a silent surprise. The ramp becomes meaningful again once more contacts are approved into this campaign.

## Verified

Ran the exact crontab command manually, twice, against real production data: correctly held at 30/day (zero real sends so far, not enough evidence), correctly sent a real status email to jamatab77@gmail.com both times, left `daily_limit` unchanged in the database (confirmed by direct query), and state file (`scripts/.ramp-state-huanda.json`, intentionally not committed to git - runtime state, never leaves this machine) updated correctly.
