/**
 * AI Sales email worker — persistent campaign executor + inbound sync.
 * Runs as a PM2 process (ai-sales-mailer), NOT tied to any browser.
 *
 * Loop (every POLL_MS):
 *   1. Claim due recipients across all active campaigns and send their
 *      current sequence step through the full guard matrix.
 *   2. Every SYNC_INTERVAL_MS: pull inbound mail per receive-capable
 *      mailbox (IMAP today), classify replies with the configured AI.
 *   3. Every HEALTH_CHECK_INTERVAL_MS: auto-pause any active campaign
 *      whose bounce+complaint rate has crossed the safety threshold.
 *
 * Idempotency: only recipients in "pending" are claimed; a successful send
 * transitions status immediately, so retries cannot double-send.
 */
import { loadEnvFiles } from "./lib/load-env";
import { getRepository } from "../src/server/db";
import { sendCampaignStep } from "../src/server/email/send";
import { syncMailboxes } from "../src/server/email/sync";
import { checkCampaignHealthAndAutoPause } from "../src/server/email/optimize";

loadEnvFiles();

const POLL_MS = 30_000;
const SYNC_INTERVAL_MS = 5 * 60_000;
const HEALTH_CHECK_INTERVAL_MS = 60 * 60_000; // hourly - this doesn't need to react within seconds
const BATCH = 25;
const ORIGIN = process.env.APP_ORIGIN ?? "https://sales.huanda.shop";

let stop = false;
process.on("SIGINT", () => { stop = true; });
process.on("SIGTERM", () => { stop = true; });

async function sendDue(): Promise<number> {
  const repo = getRepository();
  const now = new Date().toISOString();
  const due = await repo.listDueRecipients(now, BATCH);
  let sent = 0;
  for (const recipient of due) {
    if (stop) break;
    try {
      const campaign = await repo.getCampaign(recipient.campaignId);
      if (!campaign) continue;
      const brief = await repo.getContactBrief(recipient.contactId);
      if (!brief?.email) {
        await repo.updateRecipient(recipient.id, { status: "skipped", lastEventAt: new Date().toISOString() });
        continue;
      }
      const result = await sendCampaignStep(recipient, campaign, {
        id: recipient.contactId, email: brief.email, fullName: brief.fullName,
        title: brief.title, companyId: brief.companyId, companyName: brief.companyName, industry: brief.industry,
        country: brief.country, website: brief.website, emailStatus: brief.emailStatus,
      }, { origin: ORIGIN });
      if (result.ok) sent++;
      else console.log(`[email-worker] skipped recipient ${recipient.id}: ${result.skipped}`);
    } catch (err) {
      console.error(`[email-worker] recipient ${recipient.id} error:`, err instanceof Error ? err.message : err);
    }
  }
  return sent;
}

async function syncAll(): Promise<void> {
  const repo = getRepository();
  const brands = await repo.listBrands();
  for (const brand of brands) {
    if (stop) break;
    try {
      const { scanned, fetched } = await syncMailboxes(brand.id);
      if (fetched) console.log(`[email-worker] inbox sync ${brand.slug}: ${fetched} new message(s) across ${scanned} mailbox(es)`);
    } catch (err) {
      console.error(`[email-worker] sync ${brand.slug} error:`, err instanceof Error ? err.message : err);
    }
  }
}

async function checkHealth(): Promise<void> {
  try {
    const paused = await checkCampaignHealthAndAutoPause();
    for (const p of paused) {
      console.log(`[email-worker] auto-paused campaign ${p.campaignId} (brand ${p.brandId}): ${p.reason}`);
    }
  } catch (err) {
    console.error("[email-worker] health check error:", err instanceof Error ? err.message : err);
  }
}

async function main(): Promise<void> {
  console.log(`[email-worker] started (poll ${POLL_MS}ms, sync ${SYNC_INTERVAL_MS}ms, health check ${HEALTH_CHECK_INTERVAL_MS}ms, origin ${ORIGIN})`);
  let lastSync = 0;
  let lastHealthCheck = 0;
  while (!stop) {
    try {
      const sent = await sendDue();
      if (sent) console.log(`[email-worker] sent ${sent} email(s)`);
    } catch (err) {
      console.error("[email-worker] send loop error:", err instanceof Error ? err.message : err);
    }
    const now = Date.now();
    if (now - lastSync >= SYNC_INTERVAL_MS) {
      lastSync = now;
      await syncAll().catch(() => undefined);
    }
    if (now - lastHealthCheck >= HEALTH_CHECK_INTERVAL_MS) {
      lastHealthCheck = now;
      await checkHealth();
    }
    await sleepUnlessStopped(POLL_MS);
  }
  console.log("[email-worker] stopped");
  process.exit(0);
}

/**
 * Sleeps up to `ms`, but wakes early once `stop` is set so a SIGTERM
 * received during the idle wait doesn't add up to a full POLL_MS to
 * shutdown time — only in-flight sends/syncs (already crash-safe on their
 * own terms) should determine how long a restart takes.
 */
async function sleepUnlessStopped(ms: number): Promise<void> {
  const step = 250;
  for (let waited = 0; waited < ms && !stop; waited += step) {
    await new Promise((r) => setTimeout(r, Math.min(step, ms - waited)));
  }
}

main();
