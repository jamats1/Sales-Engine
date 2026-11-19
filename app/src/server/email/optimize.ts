import { getRepository } from "@/server/db";

/**
 * Campaign auto-pause safety net (user-approved design: "safety-net
 * only" - never pauses a campaign just because another one is doing
 * better, only to protect the sending mailbox's reputation from real
 * damage). Runs on its own interval from the mailer worker - see
 * scripts/email-worker.ts.
 *
 * A campaign is auto-paused once, the first time it crosses the
 * threshold - never auto-resumed. A human decides when (if) to turn it
 * back on, same as any other pause.
 */

/** Minimum real volume before a bounce/complaint rate means anything -
 *  below this, one unlucky bounce could swing the rate past the
 *  threshold on pure noise. */
export const MIN_SENT_FOR_HEALTH_CHECK = 30;
/** Combined bounce+complaint rate above this is real reputation damage. */
export const BOUNCE_COMPLAINT_THRESHOLD = 0.05;

export function autoPauseReason(sent: number, bouncedOrComplained: number): string {
  const pct = Math.round((bouncedOrComplained / sent) * 1000) / 10;
  return `Bounces and complaints reached ${pct}% of ${sent} emails sent (above the ${BOUNCE_COMPLAINT_THRESHOLD * 100}% safety threshold) - paused automatically to protect your sender reputation.`;
}

/**
 * Checks every active campaign in every brand; auto-pauses any that cross
 * the safety threshold. Returns the campaigns it paused, for logging.
 */
export async function checkCampaignHealthAndAutoPause(): Promise<{ campaignId: string; brandId: string; reason: string }[]> {
  const repo = getRepository();
  const brands = await repo.listBrands();
  const paused: { campaignId: string; brandId: string; reason: string }[] = [];

  for (const brand of brands) {
    const campaigns = await repo.listCampaigns(brand.id);
    for (const campaign of campaigns) {
      if (campaign.status !== "active") continue;
      if (campaign.autoPausedAt) continue; // already auto-paused once - never re-evaluate
      const { sent, bouncedOrComplained } = await repo.getCampaignHealthStats(campaign.id);
      if (sent < MIN_SENT_FOR_HEALTH_CHECK) continue;
      if (bouncedOrComplained / sent <= BOUNCE_COMPLAINT_THRESHOLD) continue;

      const reason = autoPauseReason(sent, bouncedOrComplained);
      const now = new Date().toISOString();
      await repo.updateCampaign(campaign.id, { status: "paused", autoPausedAt: now, autoPauseReason: reason });
      await repo.insertAuditEvent({
        actorId: null, brandId: brand.id, entity: "campaign", entityId: campaign.id,
        action: "auto_pause", metadata: { sent, bouncedOrComplained, reason },
      });
      paused.push({ campaignId: campaign.id, brandId: brand.id, reason });
    }
  }
  return paused;
}
