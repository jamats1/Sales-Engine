/**
 * Weekly ramp-up check for Huanda Shop's first real campaign. Run via the
 * server's own crontab (NOT this app's HTTP server, NOT a cloud agent -
 * see docs/deployment/PHASE-4I-CAMPAIGN-RAMP-UP.md for why those two were
 * ruled out: a cloud scheduler would mean handing the real production DB
 * password to an outside service, and an in-chat cron dies with the
 * session and caps out at 7 days).
 *
 * Each run: checks real send health since the last run (bounce/unsubscribe
 * rate against cumulative sends), and only if healthy, advances
 * email_campaigns.daily_limit to the next step in the agreed ramp
 * (30 -> 50 -> 80 -> 120 -> 150, then stops advancing). Either way, sends
 * a real plain-language status email through the campaign's own real
 * mailbox - no new send path, reuses the exact adapter/credentials
 * already proven in production.
 *
 * Deliberately a standalone script using the database/mailbox directly
 * (same pattern as every other one-off ops script in this directory) -
 * this is operational tooling for one campaign, not a reusable repository
 * method worth adding to the app's own Repository interface.
 *
 * State (last-checked timestamp) lives in a small local JSON file next to
 * this script - deliberately NOT committed to git (it's runtime state,
 * not source) and never leaves this machine.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { loadEnvFiles } from "./lib/load-env";

const CAMPAIGN_ID = "fcfaf15b-ab7b-4754-8a29-f16a93cb4c53";
const MAILBOX_ID = "ce84ed4d-5ff4-496c-becc-2b91545b6f49"; // amber@huanda.shop
const STATUS_TO = "jamatab77@gmail.com";
const RAMP = [30, 50, 80, 120, 150];
const STATE_PATH = path.join(__dirname, ".ramp-state-huanda.json");

function loadState(): { lastCheckedAt: string } {
  if (!existsSync(STATE_PATH)) return { lastCheckedAt: new Date(0).toISOString() };
  return JSON.parse(readFileSync(STATE_PATH, "utf8"));
}
function saveState(s: { lastCheckedAt: string }) {
  writeFileSync(STATE_PATH, JSON.stringify(s, null, 2));
}

async function eventCounts(client: Client, since: string) {
  const r = await client.query(
    `select e.type, count(*) from email_events e
     join email_messages m on m.id = e.message_id
     where m.campaign_id = $1 and e.created_at > $2
     group by e.type`,
    [CAMPAIGN_ID, since],
  );
  const counts: Record<string, number> = { sent: 0, replied: 0, bounced: 0 };
  for (const row of r.rows) counts[row.type] = Number(row.count);
  const unsub = await client.query(
    "select count(*) from email_campaign_recipients where campaign_id = $1 and status = 'unsubscribed' and last_event_at > $2",
    [CAMPAIGN_ID, since],
  );
  return { sent: counts.sent ?? 0, replied: counts.replied ?? 0, bounced: counts.bounced ?? 0, unsubscribed: Number(unsub.rows[0].count) };
}

async function main() {
  loadEnvFiles();
  const { getRepository } = await import("../src/server/db");
  const { decryptSecrets } = await import("../src/server/email/crypto");
  const { getAdapter } = await import("../src/server/email/adapters");
  const repo = getRepository();

  const client = new Client({ connectionString: process.env.SUPABASE_DB_URL });
  await client.connect();

  const now = new Date();
  const state = loadState();
  const since = state.lastCheckedAt;

  const campaign = await repo.getCampaign(CAMPAIGN_ID);
  if (!campaign) throw new Error("Campaign not found - has it been deleted?");

  const recent = await eventCounts(client, since);
  const cumulative = await eventCounts(client, new Date(0).toISOString());
  await client.end();

  const badRate = cumulative.sent > 0 ? (cumulative.bounced + cumulative.unsubscribed) / cumulative.sent : 0;
  // Zero sends so far is NOT "healthy" - it's "no evidence yet". Only
  // actual send activity with a low bad-rate earns an increase; the
  // ramp should never advance on the strength of silence.
  const hasEvidence = cumulative.sent >= 5; // a handful of real sends before trusting the rate at all
  const healthy = hasEvidence && badRate <= 0.03;

  const idx = RAMP.indexOf(campaign.dailyLimit);
  let newLimit = campaign.dailyLimit;
  let action: string;
  if (idx === -1) {
    action = `Limit (${campaign.dailyLimit}/day) isn't one of the agreed ramp steps (30/50/80/120/150) - looks like it was changed by hand, so I left it alone rather than guess.`;
  } else if (idx === RAMP.length - 1) {
    action = "Already at the final step (150/day) - ramp complete, no further increases.";
  } else if (!hasEvidence) {
    action = `Holding at ${campaign.dailyLimit}/day - only ${cumulative.sent} real send(s) so far, not enough yet to judge health.`;
  } else if (!healthy) {
    action = `Held at ${campaign.dailyLimit}/day - bounce+unsubscribe rate is ${(badRate * 100).toFixed(1)}% (cumulative), above the 3% safety line.`;
  } else {
    newLimit = RAMP[idx + 1]!;
    await repo.updateCampaign(CAMPAIGN_ID, { dailyLimit: newLimit });
    action = `Raised from ${campaign.dailyLimit}/day to ${newLimit}/day - send health looks good (${(badRate * 100).toFixed(1)}% cumulative bounce+unsubscribe).`;
  }

  const totalRecipients = (await repo.listCampaignRecipients(CAMPAIGN_ID, { limit: 1 })).total;
  const subject = `Huanda campaign — weekly check: ${action.startsWith("Raised") ? `now ${newLimit}/day` : `holding at ${campaign.dailyLimit}/day`}`;
  const body = [
    `Weekly check-in for "${campaign.name}".`,
    ``,
    `This past week: ${recent.sent} sent, ${recent.replied} replied, ${recent.bounced} bounced.`,
    `All time: ${cumulative.sent} sent, ${cumulative.replied} replied, ${cumulative.bounced} bounced, ${cumulative.unsubscribed} unsubscribed, out of ${totalRecipients} total contacts in this campaign.`,
    ``,
    action,
    ``,
    totalRecipients <= newLimit
      ? `Note: this campaign only has ${totalRecipients} real contacts total, so the daily limit isn't actually the bottleneck here anymore - once all ${totalRecipients} have been through the sequence, nothing more goes out regardless of the limit. This setting will matter again once more contacts are approved into this campaign.`
      : "",
  ].filter(Boolean).join("\n");

  const mailbox = (await repo.getMailbox(MAILBOX_ID))!;
  const enc = await repo.getMailboxSecrets(mailbox.id);
  if (enc) {
    const secrets = decryptSecrets(enc) as unknown as import("../src/server/email/types").MailboxSecrets;
    const adapter = getAdapter(mailbox, secrets);
    await adapter.send({ to: STATUS_TO, subject, text: body, html: `<pre style="font-family:inherit;white-space:pre-wrap">${body.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</pre>` });
    console.log("status email sent to", STATUS_TO);
  } else {
    console.error("no mailbox credentials - status email NOT sent:", body);
  }

  saveState({ lastCheckedAt: now.toISOString() });
  console.log(body);
}

main().catch((err) => { console.error(err); process.exit(1); });
