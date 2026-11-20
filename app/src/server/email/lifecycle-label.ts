import type { CampaignStatus } from "./types";

/**
 * Display-only label distinguishing "still sending" from "done sending,
 * now just listening for replies" within the single stored "active"
 * status (master brief: wants these as separate lifecycle states, but the
 * real campaign.status enum is read by 17 files including the auto-pause
 * safety net - rewriting it is a wide, risky refactor for a cosmetic gain,
 * so this computes a label instead of changing anything stored).
 * Returns null whenever there's nothing meaningful to add beyond the
 * existing status badge (not active, or nothing ever sent to anyone).
 */
export function computeLifecyclePhase(
  status: CampaignStatus, totalRecipients: number, pendingRecipients: number,
): string | null {
  if (status !== "active" || totalRecipients === 0) return null;
  return pendingRecipients > 0 ? "Sending" : "Listening for replies";
}
