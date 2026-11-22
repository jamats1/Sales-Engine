import { getRepository } from "@/server/db";
import type {
  EmailCampaign, EmailCampaignRecipient, EmailMailbox, EmailSequenceStep,
} from "./types";

/**
 * Sending safeguards — the single source of truth for "may this recipient
 * receive this step now?". Used by the background worker AND the manual
 * "send now" path. Every check names its reason; nothing is silent.
 */
export type SendBlockReason =
  | "recipient_not_pending" | "campaign_not_active" | "outside_window"
  | "suppressed" | "replied" | "bounced" | "unsubscribed"
  | "mailbox_unavailable" | "mailbox_daily_limit" | "mailbox_hourly_limit"
  | "campaign_daily_limit" | "no_mailbox_configured" | "no_step";

export interface SendDecision {
  ok: boolean;
  reason?: SendBlockReason;
  mailbox?: EmailMailbox;
  step?: EmailSequenceStep;
}

function inWindow(campaign: EmailCampaign, now: Date, tzOffsetMinutes: number): boolean {
  const local = new Date(now.getTime() + tzOffsetMinutes * 60_000);
  const day = local.getUTCDay();
  if (!campaign.permittedDays.includes(day)) return false;
  const hour = local.getUTCHours();
  return hour >= campaign.windowStartHour && hour < campaign.windowEndHour;
}

function tzOffsetMinutes(timezone: string, date: Date): number {
  try {
    const utc = new Date(date.toLocaleString("en-US", { timeZone: "UTC" }));
    const local = new Date(date.toLocaleString("en-US", { timeZone: timezone }));
    return (local.getTime() - utc.getTime()) / 60_000;
  } catch {
    return 0;
  }
}

/**
 * A personalized_email_drafts row (Phase 7) is genuinely unique text per
 * company — a different kind of content than the shared, {{token}}-templated
 * sequence_steps every recipient in a campaign otherwise gets. Approving a
 * draft never by itself made it sendable: sendCampaignStep only ever read
 * sequence_steps, so an approved draft had no path into a real send (found
 * while verifying Phase 8.4's "first controlled outreach" readiness — the 5
 * real campaigns have zero sequence steps each). This builds a step-0-only,
 * synthetic step from an approved draft so it can go through the EXACT same
 * evaluateSend/sendCampaignStep safety checks as a templated one, with an
 * unsubscribe footer appended (the stored draft text never contains the
 * {{unsubscribe_url}} token personalize() looks for, since it was written
 * for the human-review queue, not for direct sending).
 */
async function findPersonalizedStep(
  repo: ReturnType<typeof getRepository>,
  campaignId: string,
  brandId: string,
  companyId: string | null,
  stepIndex: number,
): Promise<EmailSequenceStep | null> {
  if (stepIndex !== 0 || !companyId) return null;
  const drafts = await repo.listPersonalizedEmailDrafts(brandId, { campaignId, companyId, reviewStatus: "approved" });
  const draft = drafts[0];
  if (!draft) return null;
  return {
    id: `draft:${draft.id}`, campaignId, stepIndex: 0, delayDays: 0,
    subject: draft.subject,
    body: `${draft.body}\n\n---\nTo stop receiving emails like this, click here: {{unsubscribe_url}}`,
  };
}

export async function evaluateSend(
  recipient: EmailCampaignRecipient,
  campaign: EmailCampaign,
  opts: { mailbox?: EmailMailbox | null; now?: Date; companyId?: string | null } = {},
): Promise<SendDecision> {
  const repo = getRepository();
  const now = opts.now ?? new Date();

  if (recipient.status !== "pending") return { ok: false, reason: "recipient_not_pending" };
  if (campaign.status !== "active") return { ok: false, reason: "campaign_not_active" };
  if (campaign.scheduleAt && campaign.scheduleAt > now.toISOString()) {
    return { ok: false, reason: "campaign_not_active" };
  }
  if (!inWindow(campaign, now, tzOffsetMinutes(campaign.timezone, now))) {
    return { ok: false, reason: "outside_window" };
  }

  const contactEmail = await repo.getContactEmail(recipient.contactId);
  if (contactEmail && await repo.isSuppressed(campaign.brandId, contactEmail)) {
    return { ok: false, reason: "suppressed" };
  }

  const personalizedStep = await findPersonalizedStep(repo, campaign.id, campaign.brandId, opts.companyId ?? null, recipient.currentStep);
  const steps = await repo.listSequenceSteps(campaign.id);
  const step = personalizedStep ?? steps.find((s) => s.stepIndex === recipient.currentStep);
  if (!step) return { ok: false, reason: "no_step" };

  // Mailbox selection: explicit override (manual send) or round-robin.
  let mailbox = opts.mailbox ?? null;
  if (!mailbox) {
    const mailboxes = (await repo.listMailboxes(campaign.brandId))
      .filter((m) => campaign.mailboxIds.includes(m.id) && m.sendingStatus === "active");
    if (!mailboxes.length) return { ok: false, reason: "no_mailbox_configured" };
    mailbox = mailboxes[recipient.sentCount % mailboxes.length]!;
  }
  if (mailbox.sendingStatus !== "active") return { ok: false, reason: "mailbox_unavailable" };
  // A mailbox in auth/health error (e.g. expired credentials) must not be
  // retried every poll cycle — operator reconnection (or a successful
  // connection test, which resets health) clears this.
  if (mailbox.health === "error") return { ok: false, reason: "mailbox_unavailable" };

  const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
  const hourStart = new Date(now); hourStart.setMinutes(0, 0, 0);
  const sentToday = await repo.countMailboxEvents(mailbox.id, "sent", dayStart.toISOString());
  if (mailbox.dailyLimit > 0 && sentToday >= mailbox.dailyLimit) return { ok: false, reason: "mailbox_daily_limit" };
  const sentHour = await repo.countMailboxEvents(mailbox.id, "sent", hourStart.toISOString());
  if (mailbox.hourlyLimit > 0 && sentHour >= mailbox.hourlyLimit) return { ok: false, reason: "mailbox_hourly_limit" };

  const campaignSentToday = await repo.countEvents(campaign.brandId, "sent", dayStart.toISOString());
  if (campaign.dailyLimit > 0 && campaignSentToday >= campaign.dailyLimit) {
    return { ok: false, reason: "campaign_daily_limit" };
  }

  return { ok: true, mailbox, step };
}

// ── Send-failure classification ─────────────────────────────
// Shared by sendCampaignStep (send.ts) and replyToThreadAction
// (email-actions.ts) so a mailbox's health/auth status is updated
// consistently regardless of which path hit the failure.
export function classifySendError(err: unknown): { message: string; authLike: boolean } {
  const message = err instanceof Error ? err.message.slice(0, 200) : "Could not send — unknown error.";
  const authLike = /auth|credential|token|login|535|invalid/i.test(message);
  return { message, authLike };
}

// ── Personalization substitution ──────────────────────────────
export interface PersonalizationContext {
  firstName?: string | null;
  fullName?: string | null;
  title?: string | null;
  companyName?: string | null;
  industry?: string | null;
  country?: string | null;
  website?: string | null;
  unsubscribeUrl: string;
  /** Resolved once per send, before calling personalize() - see
   *  resolveCatalogUrl() in send.ts - never fetched here. */
  catalogUrl?: string | null;
}

/**
 * `unsubscribeOverride`, when given, replaces the real unsubscribe URL in
 * {{unsubscribe_url}} - used only to swap in a safe placeholder token for
 * the HTML build (see UNSUBSCRIBE_HTML_TOKEN in signatures.ts), so it can
 * survive this string's later HTML-escaping and be turned into a real
 * clickable link afterward instead of showing the raw URL as plain text.
 */
export function personalize(template: string, ctx: PersonalizationContext, unsubscribeOverride?: string): string {
  const map: Record<string, string | undefined> = {
    first_name: ctx.firstName ?? undefined,
    full_name: ctx.fullName ?? undefined,
    title: ctx.title ?? undefined,
    job_title: ctx.title ?? undefined,
    company: ctx.companyName ?? undefined,
    company_name: ctx.companyName ?? undefined,
    industry: ctx.industry ?? undefined,
    country: ctx.country ?? undefined,
    website: ctx.website ?? undefined,
    unsubscribe_url: unsubscribeOverride ?? ctx.unsubscribeUrl,
    catalog_url: ctx.catalogUrl ?? undefined,
  };
  return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (raw, key: string) => {
    if (key === "unsubscribe_url") return unsubscribeOverride ?? ctx.unsubscribeUrl;
    const value = map[key];
    return value === undefined || value === null ? raw : value; // never fabricate
  });
}
