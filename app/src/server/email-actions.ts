"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActionContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { encryptSecrets } from "@/server/email/crypto";
import { getAdapter } from "@/server/email/adapters";
import { decryptSecrets } from "@/server/email/crypto";
import { checkDomainDns } from "@/server/email/dns";
import { generateDraft } from "@/server/email/ai";
import { sendCampaignStep, canLaunchCampaign } from "@/server/email/send";
import { getSignatureForMailbox, buildOutboundHtml, buildOutboundText } from "@/server/email/signatures";
import { classifySendError } from "@/server/email/guards";
import { isOutboundSendingEnabled, OUTBOUND_PAUSED_MESSAGE } from "@/server/email/outbound-mode";
import type { CampaignTone, EmailProvider } from "@/server/email/types";

/**
 * Email module server actions. Authorization: authenticated session +
 * workspace membership via requireActionContext; configuration mutations
 * additionally require the admin role. Replies/notes are allowed for any
 * member (researcher/sales included).
 */

async function requireEmailAdmin() {
  const ctx = await requireActionContext();
  if (ctx.brand.role !== "admin") throw new Error("Administrator role required.");
  return ctx;
}

const PROVIDERS: EmailProvider[] = ["smtp", "gmail", "microsoft", "resend", "sendgrid", "mailgun", "ses"];

const mailboxSchema = z.object({
  name: z.string().trim().min(2).max(80),
  emailAddress: z.string().email(),
  provider: z.enum(PROVIDERS as [EmailProvider, ...EmailProvider[]]),
  smtp_host: z.string().trim().optional(),
  smtp_port: z.coerce.number().int().positive().optional(),
  smtp_security: z.enum(["none", "ssl", "starttls"]).optional(),
  smtp_user: z.string().trim().optional(),
  smtp_password: z.string().optional(),
  imap_host: z.string().trim().optional(),
  imap_port: z.coerce.number().int().positive().optional(),
  imap_security: z.enum(["none", "ssl", "starttls"]).optional(),
  imap_user: z.string().trim().optional(),
  imap_password: z.string().optional(),
  api_key: z.string().optional(),
  region: z.string().trim().optional(),
  daily_limit: z.coerce.number().int().min(0).default(50),
  hourly_limit: z.coerce.number().int().min(0).default(20),
  timezone: z.string().trim().default("UTC"),
});

export async function createMailboxAction(
  _prev: { error: string | null; id?: string },
  formData: FormData,
): Promise<{ error: string | null; id?: string }> {
  const ctx = await requireEmailAdmin();
  const parsed = mailboxSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  if (d.provider === "smtp" && (!d.smtp_host || !d.smtp_password)) {
    return { error: "SMTP host and password are required for SMTP mailboxes." };
  }
  if (["resend", "sendgrid", "mailgun"].includes(d.provider) && !d.api_key) {
    return { error: "API key is required for this provider." };
  }
  if (d.provider === "ses" && (!d.api_key || !d.smtp_password)) {
    return { error: "SES requires an access key id (API key field) and secret access key (password field)." };
  }
  if ((d.provider === "gmail" || d.provider === "microsoft") && !d.api_key) {
    return { error: "Paste the OAuth refresh token (API key field) — full OAuth button flow ships with provider app registration." };
  }

  const repo = getRepository();
  const providerConfig: Record<string, unknown> = {};
  if (d.provider === "smtp") {
    Object.assign(providerConfig, {
      smtp_host: d.smtp_host, smtp_port: d.smtp_port ?? 587, smtp_security: d.smtp_security ?? "starttls",
      smtp_user: d.smtp_user ?? d.emailAddress,
      imap_host: d.imap_host, imap_port: d.imap_port ?? 993, imap_security: d.imap_security ?? "ssl",
      imap_user: d.imap_user ?? d.emailAddress,
    });
    if (!d.imap_host) return { error: "IMAP host is required for two-way (send + receive) SMTP mailboxes." };
  }
  if (d.region) providerConfig.region = d.region;

  const id = await repo.createMailbox({
    brandId: ctx.brand.id,
    name: d.name, emailAddress: d.emailAddress.toLowerCase(), provider: d.provider,
    providerConfig, sendingStatus: "active", authStatus: "untested", health: "untested",
    dailyLimit: d.daily_limit, hourlyLimit: d.hourly_limit, timezone: d.timezone,
  });
  const secrets: Record<string, string> = {};
  if (d.smtp_password) secrets.smtp_password = d.smtp_password;
  if (d.imap_password) secrets.imap_password = d.imap_password;
  if (d.api_key) {
    if (d.provider === "ses") secrets.ses_access_key_id = d.api_key;
    else if (d.provider === "gmail" || d.provider === "microsoft") secrets.oauth_refresh_token = d.api_key;
    else secrets.api_key = d.api_key;
    if (d.provider === "ses") secrets.ses_secret_access_key = d.smtp_password ?? "";
  }
  await repo.setMailboxSecrets(id, encryptSecrets(secrets));
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "mailbox", entityId: id,
    action: "create", metadata: { emailAddress: d.emailAddress, provider: d.provider },
  });

  revalidatePath("/mailboxes");
  return { error: null, id };
}

export async function testMailboxAction(mailboxId: string): Promise<{ error: string | null; ok?: boolean }> {
  const ctx = await requireEmailAdmin();
  const repo = getRepository();
  const mailbox = await repo.getMailbox(mailboxId);
  if (!mailbox || mailbox.brandId !== ctx.brand.id) return { error: "Mailbox not found." };
  const enc = await repo.getMailboxSecrets(mailboxId);
  if (!enc) return { error: "No credentials stored for this mailbox." };
  try {
    await getAdapter(mailbox, decryptSecrets(enc)).test();
    await repo.updateMailbox(mailboxId, { health: "ok", authStatus: "ok" });
    return { error: null, ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 200) : "connection failed";
    await repo.updateMailbox(mailboxId, {
      health: "error",
      authStatus: /auth|credential|token|login|535|invalid/i.test(message) ? "error" : mailbox.authStatus,
    });
    return { error: message };
  }
}

export async function setMailboxStatusAction(mailboxId: string, status: "active" | "paused" | "disconnected") {
  const ctx = await requireEmailAdmin();
  const mailbox = await getRepository().getMailbox(mailboxId);
  if (!mailbox || mailbox.brandId !== ctx.brand.id) return { error: "Mailbox not found." };
  await getRepository().updateMailbox(mailboxId, { sendingStatus: status });
  await getRepository().insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "mailbox", entityId: mailboxId,
    action: "status_change", metadata: { from: mailbox.sendingStatus, to: status },
  });
  revalidatePath("/mailboxes");
  return { error: null };
}

export async function updateMailboxLimitsAction(mailboxId: string, formData: FormData) {
  const ctx = await requireEmailAdmin();
  const mailbox = await getRepository().getMailbox(mailboxId);
  if (!mailbox || mailbox.brandId !== ctx.brand.id) return { error: "Mailbox not found." };
  const dailyLimit = Number(formData.get("daily_limit") ?? 50);
  const hourlyLimit = Number(formData.get("hourly_limit") ?? 20);
  const timezone = String(formData.get("timezone") ?? "UTC");
  await getRepository().updateMailbox(mailboxId, { dailyLimit, hourlyLimit, timezone });
  await getRepository().insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "mailbox", entityId: mailboxId,
    action: "update_limits", metadata: { dailyLimit, hourlyLimit, timezone },
  });
  revalidatePath("/mailboxes");
  return { error: null };
}

export async function deleteMailboxAction(mailboxId: string) {
  const ctx = await requireEmailAdmin();
  const mailbox = await getRepository().getMailbox(mailboxId);
  if (!mailbox || mailbox.brandId !== ctx.brand.id) return { error: "Mailbox not found." };
  await getRepository().deleteMailbox(mailboxId);
  await getRepository().insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "mailbox", entityId: mailboxId,
    action: "delete", metadata: { emailAddress: mailbox.emailAddress, provider: mailbox.provider },
  });
  revalidatePath("/mailboxes");
  return { error: null };
}

export async function addDomainAction(formData: FormData): Promise<{ error: string | null }> {
  const ctx = await requireEmailAdmin();
  const domain = String(formData.get("domain") ?? "").trim().toLowerCase();
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) return { error: "Enter a valid domain." };
  await getRepository().upsertDomain(ctx.brand.id, domain);
  await getRepository().insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "domain", entityId: null,
    action: "add_domain", metadata: { domain },
  });
  revalidatePath("/mailboxes");
  return { error: null };
}

export async function verifyDomainAction(domainId: string): Promise<{ error: string | null }> {
  await requireEmailAdmin();
  const repo = getRepository();
  const domains = await repo.listDomains((await requireActionContext()).brand.id);
  const domain = domains.find((d) => d.id === domainId);
  if (!domain) return { error: "Domain not found." };
  const result = await checkDomainDns(domain.domain);
  const verified = result.spf === "valid" && result.dkim === "valid" && result.dmarc === "valid";
  await repo.updateDomain(domainId, {
    spfStatus: result.spf, dkimStatus: result.dkim, dmarcStatus: result.dmarc,
    checkedAt: result.checkedAt, verified,
  });
  revalidatePath("/mailboxes");
  return { error: null };
}

// ── Campaigns ─────────────────────────────────────────────────
const campaignSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional(),
  targetMarket: z.string().trim().optional(),
  country: z.string().trim().optional(),
  industry: z.string().trim().optional(),
  offering: z.string().trim().min(3, "Describe the product/service being promoted."),
  tone: z.enum(["professional", "conversational", "executive", "technical", "commercial"]).default("professional"),
  aiEnabled: z.string().optional(),
});

export async function createCampaignAction(
  _prev: { error: string | null; id?: string },
  formData: FormData,
): Promise<{ error: string | null; id?: string }> {
  const ctx = await requireEmailAdmin();
  const parsed = campaignSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const id = await getRepository().createCampaign({
    brandId: ctx.brand.id, name: d.name, description: d.description || null,
    targetMarket: d.targetMarket || null, country: d.country || null,
    industry: d.industry || null, offering: d.offering, status: "draft",
    tone: d.tone as CampaignTone, aiEnabled: d.aiEnabled === "on" || d.aiEnabled === "true",
    mailboxIds: [], dailyLimit: 100, timezone: "UTC", permittedDays: [1, 2, 3, 4, 5],
    windowStartHour: 8, windowEndHour: 18, scheduleAt: null, createdBy: ctx.user.id,
  });
  revalidatePath("/campaigns");
  return { error: null, id };
}

export async function updateCampaignConfigAction(campaignId: string, formData: FormData) {
  const ctx = await requireEmailAdmin();
  const existing = await getRepository().getCampaign(campaignId);
  if (!existing || existing.brandId !== ctx.brand.id) return { error: "Campaign not found." };
  const owned = new Set((await getRepository().listMailboxes(ctx.brand.id)).map((m) => m.id));
  const mailboxIds = formData.getAll("mailboxIds").map(String).filter((id) => owned.has(id));
  await getRepository().updateCampaign(campaignId, {
    mailboxIds,
    dailyLimit: Number(formData.get("daily_limit") ?? 100),
    timezone: String(formData.get("timezone") ?? "UTC"),
    permittedDays: formData.getAll("permitted_days").map(Number),
    windowStartHour: Number(formData.get("window_start_hour") ?? 8),
    windowEndHour: Number(formData.get("window_end_hour") ?? 18),
    scheduleAt: formData.get("schedule_at") ? new Date(String(formData.get("schedule_at"))).toISOString() : null,
  });
  revalidatePath(`/campaigns/${campaignId}`);
  return { error: null };
}

export async function setCampaignStatusAction(campaignId: string, status: string): Promise<{ error: string | null; reasons?: string[] }> {
  const ctx = await requireEmailAdmin();
  if (status === "active" && !isOutboundSendingEnabled()) return { error: OUTBOUND_PAUSED_MESSAGE };
  const repo = getRepository();
  const campaign = await repo.getCampaign(campaignId);
  if (!campaign || campaign.brandId !== ctx.brand.id) return { error: "Campaign not found." };
  const allowed: Record<string, string[]> = {
    active: ["draft", "pending_approval", "scheduled", "paused"],
    paused: ["active"],
    cancelled: ["draft", "pending_approval", "scheduled", "active", "paused"],
    completed: ["active"],
  };
  if (!allowed[status]?.includes(campaign.status)) {
    return { error: `Cannot move campaign from "${campaign.status}" to "${status}".` };
  }
  if (status === "active") {
    const { ok, reasons } = await canLaunchCampaign(campaign);
    if (!ok) return { error: "Launch check failed.", reasons };
  }
  // Relaunching an auto-paused campaign clears the auto-pause record - a
  // human has now explicitly decided to turn it back on, so it's eligible
  // to be auto-paused again later if it's still unhealthy, instead of
  // being permanently skipped by the "already auto-paused once" guard.
  const clearAutoPause = status === "active" && campaign.autoPausedAt
    ? { autoPausedAt: null, autoPauseReason: null }
    : {};
  await repo.updateCampaign(campaignId, { status: status as never, ...clearAutoPause });
  revalidatePath("/campaigns");
  revalidatePath(`/campaigns/${campaignId}`);
  return { error: null };
}

const stepSchema = z.object({
  stepIndex: z.number().int().min(0),
  subject: z.string().min(3).max(200),
  body: z.string().min(10).max(8000),
  delayDays: z.number().int().min(0).max(90),
});

export async function saveSequenceAction(campaignId: string, stepsJson: string): Promise<{ error: string | null }> {
  const ctx = await requireEmailAdmin();
  const existing = await getRepository().getCampaign(campaignId);
  if (!existing || existing.brandId !== ctx.brand.id) return { error: "Campaign not found." };
  try {
    const steps = z.array(stepSchema).parse(JSON.parse(stepsJson));
    if (!steps.length) return { error: "Add at least one step." };
    await getRepository().setSequenceSteps(campaignId, steps);
    revalidatePath(`/campaigns/${campaignId}`);
    return { error: null };
  } catch {
    return { error: "Invalid sequence data." };
  }
}

export async function addRecipientsAction(campaignId: string, contactIdsJson: string): Promise<{ error: string | null; added?: number; suppressed?: number }> {
  const ctx = await requireEmailAdmin();
  const existing = await getRepository().getCampaign(campaignId);
  if (!existing || existing.brandId !== ctx.brand.id) return { error: "Campaign not found." };
  try {
    const contactIds = z.array(z.string().uuid()).parse(JSON.parse(contactIdsJson));
    const result = await getRepository().addCampaignRecipients(campaignId, contactIds);
    revalidatePath(`/campaigns/${campaignId}`);
    return { error: null, added: result.added, suppressed: result.suppressed };
  } catch {
    return { error: "Invalid contact selection." };
  }
}

export async function aiDraftAction(input: {
  campaignId: string; stepIndex: number; previousBody?: string;
}): Promise<{ error: string | null; subject?: string; body?: string; aiEnabled?: boolean }> {
  const ctx = await requireEmailAdmin();
  const repo = getRepository();
  const campaign = await repo.getCampaign(input.campaignId);
  if (!campaign || campaign.brandId !== ctx.brand.id) return { error: "Campaign not found." };
  const steps = await repo.listSequenceSteps(campaign.id);
  const previous = steps.find((s) => s.stepIndex === input.stepIndex - 1)?.body ?? input.previousBody ?? null;
  const draft = await generateDraft({
    contactName: null, title: null, companyName: null, industry: null,
    country: null, website: null, companyDescription: null,
    offering: campaign.offering ?? "", tone: campaign.tone,
    stepIndex: input.stepIndex, previousBody: previous,
    brandId: ctx.brand.id,
  });
  if (!draft) return { error: null, aiEnabled: false };
  return { error: null, subject: draft.subject, body: draft.body, aiEnabled: true };
}

const draftReviewSchema = z.object({
  status: z.enum(["approved", "rejected", "edited"]),
  subject: z.string().min(1).max(200).optional(),
  body: z.string().min(1).max(8000).optional(),
});

/** Human approval gate for per-company AI-written drafts (Phase 7 Task 4/5).
 *  This never sends anything — it only records a reviewer's decision on a
 *  draft already sitting in personalized_email_drafts. Sending still goes
 *  through the existing campaign/recipient/sequence-step path. */
export async function reviewPersonalizedEmailDraftAction(
  draftId: string,
  input: { status: "approved" | "rejected" | "edited"; subject?: string; body?: string },
): Promise<{ error: string | null }> {
  const ctx = await requireEmailAdmin();
  const parsed = draftReviewSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid review input." };
  if (parsed.data.status === "edited" && (!parsed.data.subject || !parsed.data.body)) {
    return { error: "Subject and body are required when saving an edit." };
  }
  await getRepository().reviewPersonalizedEmailDraft(
    ctx.brand.id, draftId, parsed.data.status, ctx.user.id,
    parsed.data.status === "edited" ? { subject: parsed.data.subject!, body: parsed.data.body! } : undefined,
  );
  revalidatePath("/campaigns");
  return { error: null };
}

// ── Inbox ─────────────────────────────────────────────────────
/** Splits a comma/semicolon/newline-separated address field, trims, drops
 *  blanks - shared by reply and forward composers. Does not validate
 *  syntax beyond that; an invalid address simply fails at send time with
 *  whatever error the provider gives, same as the existing `to` field
 *  always has. */
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_ATTACHMENT_BYTES = 25 * 1024 * 1024;

/** Reads every non-empty file from the "attachments" field, buffers it,
 *  and enforces the same per-file/combined caps on both the reply and
 *  forward composers. Returns an error instead of throwing - the caller
 *  surfaces it exactly like any other validation failure, before ever
 *  attempting to send. */
async function readAttachments(formData: FormData): Promise<{
  attachments: { filename: string; content: Buffer; contentType: string }[]; error: string | null;
}> {
  const files = formData.getAll("attachments").filter((f): f is File => f instanceof File && f.size > 0);
  let total = 0;
  const attachments: { filename: string; content: Buffer; contentType: string }[] = [];
  for (const f of files) {
    if (f.size > MAX_ATTACHMENT_BYTES) {
      return { attachments: [], error: `"${f.name}" is too large (max 20MB per file).` };
    }
    total += f.size;
    if (total > MAX_TOTAL_ATTACHMENT_BYTES) {
      return { attachments: [], error: "Attachments are too large together (max 25MB total)." };
    }
    attachments.push({
      filename: f.name, content: Buffer.from(await f.arrayBuffer()),
      contentType: f.type || "application/octet-stream",
    });
  }
  return { attachments, error: null };
}

function splitAddresses(raw: FormDataEntryValue | null): string[] {
  return String(raw ?? "").split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
}

/** Cc/Bcc, filtered against suppression and de-duplicated against `to`/
 *  self/each other. Returns which were dropped for suppression, so the
 *  caller can tell the user rather than silently discarding anyone -
 *  mirrors the existing `to`-suppression check (email-actions.ts's own
 *  prior fix), extended to the addresses that check never covered. */
async function filterSuppressedCcBcc(
  brandId: string, addresses: string[], exclude: Set<string>,
): Promise<{ kept: string[]; suppressed: string[] }> {
  const repo = getRepository();
  const seen = new Set(exclude);
  const kept: string[] = []; const suppressed: string[] = [];
  for (const raw of addresses) {
    const addr = raw.toLowerCase();
    if (seen.has(addr)) continue;
    seen.add(addr);
    if (await repo.isSuppressed(brandId, addr)) suppressed.push(raw);
    else kept.push(raw);
  }
  return { kept, suppressed };
}

export async function replyToThreadAction(threadId: string, formData: FormData): Promise<{ error: string | null; suppressedCcBcc?: string[] }> {
  if (!isOutboundSendingEnabled()) return { error: OUTBOUND_PAUSED_MESSAGE };
  const ctx = await requireActionContext();
  const repo = getRepository();
  const thread = await repo.getThread(threadId);
  if (!thread || thread.brandId !== ctx.brand.id) return { error: "Conversation not found." };
  const body = String(formData.get("body") ?? "").trim();
  if (body.length < 2) return { error: "Reply cannot be empty." };

  const messages = await repo.listMessages(threadId);
  const lastInbound = [...messages].reverse().find((m) => m.direction === "inbound");
  const mailbox = thread.mailboxId ? await repo.getMailbox(thread.mailboxId) : null;
  if (!mailbox) return { error: "No mailbox attached to this conversation." };
  const enc = await repo.getMailboxSecrets(mailbox.id);
  if (!enc) return { error: "Mailbox credentials are missing." };
  const to = lastInbound?.fromAddress ?? messages.find((m) => m.direction === "inbound")?.fromAddress;
  if (!to) return { error: "No inbound sender to reply to." };
  // Found during suppression-safeguard verification: this path had no
  // suppression check at all — a manual reply would send to an address
  // that unsubscribed, bounced, or was manually suppressed, even though
  // the campaign-send path (evaluateSend) has always enforced this.
  if (await repo.isSuppressed(ctx.brand.id, to)) {
    return { error: "This address is suppressed (unsubscribed, bounced, or manually blocked) and cannot be emailed." };
  }

  const replyAll = formData.get("replyAll") === "on";
  const exclude = new Set([to.toLowerCase(), mailbox.emailAddress.toLowerCase()]);
  const rawCc = replyAll
    ? [...(lastInbound?.toAddresses ?? []), ...(lastInbound?.ccAddresses ?? [])]
    : splitAddresses(formData.get("cc"));
  const rawBcc = splitAddresses(formData.get("bcc"));
  const { kept: cc, suppressed: ccSuppressed } = await filterSuppressedCcBcc(ctx.brand.id, rawCc, exclude);
  const { kept: bcc, suppressed: bccSuppressed } = await filterSuppressedCcBcc(ctx.brand.id, rawBcc, new Set([...exclude, ...cc.map((a) => a.toLowerCase())]));
  const suppressedCcBcc = [...ccSuppressed, ...bccSuppressed];
  const { attachments, error: attachmentError } = await readAttachments(formData);
  if (attachmentError) return { error: attachmentError };

  const rfcId = `<ai-sales-reply-${threadId}-${Date.now()}@${mailbox.emailAddress.split("@")[1] ?? "local"}>`;
  // Signature is selected by the ACTUAL SENDING MAILBOX, never the logged-in
  // user, and is composed into the MIME message here only — it is never
  // written into `body` / bodyText below, so drafts, retries, and workspace
  // switches can never duplicate it or carry the wrong one.
  const signature = getSignatureForMailbox(mailbox.emailAddress);
  const { getAdapter } = await import("@/server/email/adapters");
  try {
    await getAdapter(mailbox, decryptSecrets(enc)).send({
      to, cc: cc.length ? cc : undefined, bcc: bcc.length ? bcc : undefined,
      subject: thread.subject.startsWith("Re:") ? thread.subject : `Re: ${thread.subject}`,
      text: buildOutboundText(body, signature), html: buildOutboundHtml(body, signature),
      replyTo: mailbox.emailAddress,
      headers: {
        "Message-ID": rfcId,
        ...(lastInbound?.rfcMessageId ? { "In-Reply-To": lastInbound.rfcMessageId, References: [lastInbound.rfcMessageId, ...lastInbound.referencesIds].join(" ") } : {}),
      },
      attachments: attachments.length ? attachments.map((a) => ({ filename: a.filename, content: a.content, contentType: a.contentType })) : undefined,
    });
  } catch (err) {
    // Found during the production acceptance audit: this call had no
    // try/catch at all — a real transient SMTP error (observed live during
    // this week's E2E testing) would throw out of a Server Action
    // uncaught, surfacing Next's generic error overlay instead of the
    // inline message this form is built to show.
    const { message, authLike } = classifySendError(err);
    await repo.updateMailbox(mailbox.id, authLike
      ? { authStatus: "error", health: "error" }
      : { health: "degraded" });
    return { error: `Send failed: ${message}. You can try again.` };
  }
  const { id: messageId } = await repo.createMessage({
    brandId: ctx.brand.id, mailboxId: mailbox.id, threadId, campaignId: thread.campaignId,
    recipientId: thread.recipientId, direction: "outbound", fromAddress: mailbox.emailAddress,
    toAddresses: [to], ccAddresses: cc, bccAddresses: bcc, subject: thread.subject, bodyText: body,
    rfcMessageId: rfcId, inReplyTo: lastInbound?.rfcMessageId ?? null,
    referencesIds: lastInbound ? [lastInbound.rfcMessageId, ...lastInbound.referencesIds].filter(Boolean) as string[] : [],
    aiClassification: null, aiConfidence: null, aiSummary: null,
    aiRecommendedAction: null, classifiedAt: null,
  });
  // The email itself already sent successfully at this point - a storage
  // failure here must not surface as "send failed" (it didn't fail to
  // send, only to keep its own record of the attachment).
  for (const a of attachments) {
    try {
      await repo.createAttachment({ messageId, filename: a.filename, contentType: a.contentType, sizeBytes: a.content.length, data: a.content });
    } catch (err) {
      console.error(`[replyToThreadAction] failed to store attachment "${a.filename}" for message ${messageId}:`, err);
    }
  }
  await repo.addEvent({ brandId: ctx.brand.id, messageId, type: "sent", provider: mailbox.provider, payload: { manual: true } });
  await repo.updateThread(threadId, { lastMessageAt: new Date().toISOString(), status: "open", isRead: true });
  revalidatePath(`/inbox/${threadId}`);
  revalidatePath("/inbox");
  if (suppressedCcBcc.length) return { error: null, suppressedCcBcc };
  return { error: null };
}

function quoteForward(original: { fromAddress: string; toAddresses: string[]; subject: string; bodyText: string; createdAt: string }): string {
  return [
    "---------- Forwarded message ----------",
    `From: ${original.fromAddress}`,
    `Date: ${new Date(original.createdAt).toUTCString()}`,
    `Subject: ${original.subject}`,
    `To: ${original.toAddresses.join(", ")}`,
    "",
    original.bodyText,
  ].join("\n");
}

/**
 * Forwards one existing message to someone new. Always starts a NEW
 * conversation (no In-Reply-To/References to the original thread) -
 * the new recipient was never part of it, so continuing that thread would
 * misattribute their reply to the original contact. Reuses the same
 * mailbox the original message belongs to; threads onto an existing open
 * conversation with the new recipient if one already exists, same lookup
 * sendCampaignStep already uses, otherwise starts one.
 */
export async function forwardMessageAction(messageId: string, formData: FormData): Promise<{ error: string | null; threadId?: string; suppressedCcBcc?: string[] }> {
  if (!isOutboundSendingEnabled()) return { error: OUTBOUND_PAUSED_MESSAGE };
  const ctx = await requireActionContext();
  const repo = getRepository();
  const original = await repo.getMessage(messageId);
  if (!original || original.brandId !== ctx.brand.id) return { error: "Original message not found." };
  const to = String(formData.get("to") ?? "").trim().toLowerCase();
  if (!to) return { error: "Enter who to forward this to." };
  const mailbox = original.mailboxId ? await repo.getMailbox(original.mailboxId) : null;
  if (!mailbox) return { error: "No mailbox attached to this conversation." };
  const enc = await repo.getMailboxSecrets(mailbox.id);
  if (!enc) return { error: "Mailbox credentials are missing." };
  if (await repo.isSuppressed(ctx.brand.id, to)) {
    return { error: "This address is suppressed (unsubscribed, bounced, or manually blocked) and cannot be emailed." };
  }

  const exclude = new Set([to, mailbox.emailAddress.toLowerCase()]);
  const { kept: cc, suppressed: ccSuppressed } = await filterSuppressedCcBcc(ctx.brand.id, splitAddresses(formData.get("cc")), exclude);
  const { kept: bcc, suppressed: bccSuppressed } = await filterSuppressedCcBcc(ctx.brand.id, splitAddresses(formData.get("bcc")), new Set([...exclude, ...cc.map((a) => a.toLowerCase())]));
  const suppressedCcBcc = [...ccSuppressed, ...bccSuppressed];
  const { attachments: newAttachments, error: attachmentError } = await readAttachments(formData);
  if (attachmentError) return { error: attachmentError };

  // A forward carries the original message's own attachments along by
  // default, same as any real email client - fetched here (not just
  // referenced) because the new message is a genuinely separate email,
  // possibly to someone who was never part of the original thread and so
  // could never otherwise reach the original's attachment.
  const carriedAttachments: { filename: string; content: Buffer; contentType: string }[] = [];
  for (const meta of await repo.listAttachments(messageId)) {
    const full = await repo.getAttachmentData(meta.id);
    if (full) carriedAttachments.push({ filename: full.filename, content: full.data, contentType: full.contentType });
  }
  const attachments = [...carriedAttachments, ...newAttachments];

  const note = String(formData.get("note") ?? "").trim();
  const body = note ? `${note}\n\n${quoteForward(original)}` : quoteForward(original);
  const subject = /^fwd:/i.test(original.subject) ? original.subject : `Fwd: ${original.subject}`;
  const rfcId = `<ai-sales-fwd-${messageId}-${Date.now()}@${mailbox.emailAddress.split("@")[1] ?? "local"}>`;
  const signature = getSignatureForMailbox(mailbox.emailAddress);
  const { getAdapter } = await import("@/server/email/adapters");
  try {
    await getAdapter(mailbox, decryptSecrets(enc)).send({
      to, cc: cc.length ? cc : undefined, bcc: bcc.length ? bcc : undefined, subject,
      text: buildOutboundText(body, signature), html: buildOutboundHtml(body, signature),
      replyTo: mailbox.emailAddress, headers: { "Message-ID": rfcId },
      attachments: attachments.length ? attachments : undefined,
    });
  } catch (err) {
    const { message, authLike } = classifySendError(err);
    await repo.updateMailbox(mailbox.id, authLike ? { authStatus: "error", health: "error" } : { health: "degraded" });
    return { error: `Send failed: ${message}. You can try again.` };
  }

  // Thread onto an existing open conversation with this recipient if one
  // exists (same contact-lookup pattern used elsewhere in this module),
  // otherwise start a new, unlinked one.
  const contact = await repo.findContactByEmail(ctx.brand.id, to);
  let threadId: string;
  if (contact) {
    const existing = (await repo.listThreads(ctx.brand.id, { status: "open", limit: 100 })).items.find((t) => t.contactId === contact.id);
    threadId = existing?.id ?? await repo.createThread({
      brandId: ctx.brand.id, mailboxId: mailbox.id, contactId: contact.id, companyId: contact.companyId,
      campaignId: null, recipientId: null, subject, status: "open", assignedTo: null,
      starred: false, needsAttention: false, isRead: true, lastMessageAt: new Date().toISOString(),
    });
  } else {
    threadId = await repo.createThread({
      brandId: ctx.brand.id, mailboxId: mailbox.id, contactId: null, companyId: null,
      campaignId: null, recipientId: null, subject, status: "open", assignedTo: null,
      starred: false, needsAttention: false, isRead: true, lastMessageAt: new Date().toISOString(),
    });
  }

  const { id: newMessageId } = await repo.createMessage({
    brandId: ctx.brand.id, mailboxId: mailbox.id, threadId, campaignId: null, recipientId: null,
    direction: "outbound", fromAddress: mailbox.emailAddress,
    toAddresses: [to], ccAddresses: cc, bccAddresses: bcc, subject, bodyText: body,
    rfcMessageId: rfcId, inReplyTo: null, referencesIds: [],
    aiClassification: null, aiConfidence: null, aiSummary: null, aiRecommendedAction: null, classifiedAt: null,
  });
  for (const a of attachments) {
    try {
      await repo.createAttachment({ messageId: newMessageId, filename: a.filename, contentType: a.contentType, sizeBytes: a.content.length, data: a.content });
    } catch (err) {
      console.error(`[forwardMessageAction] failed to store attachment "${a.filename}" for message ${newMessageId}:`, err);
    }
  }
  await repo.addEvent({ brandId: ctx.brand.id, messageId: newMessageId, type: "sent", provider: mailbox.provider, payload: { manual: true, forwardOf: messageId } });
  await repo.updateThread(threadId, { lastMessageAt: new Date().toISOString(), status: "open", isRead: true });
  revalidatePath(`/inbox/${threadId}`);
  revalidatePath("/inbox");
  return { error: null, threadId, ...(suppressedCcBcc.length ? { suppressedCcBcc } : {}) };
}

export async function updateThreadAction(threadId: string, patch: { status?: "open" | "archived"; starred?: boolean; needsAttention?: boolean; isRead?: boolean }): Promise<{ error: string | null }> {
  const ctx = await requireActionContext();
  const thread = await getRepository().getThread(threadId);
  if (!thread || thread.brandId !== ctx.brand.id) return { error: "Conversation not found." };
  await getRepository().updateThread(threadId, patch);
  revalidatePath("/inbox");
  if (patch.status) revalidatePath(`/inbox/${threadId}`);
  return { error: null };
}

export async function addThreadNoteAction(threadId: string, formData: FormData): Promise<{ error: string | null }> {
  const ctx = await requireActionContext();
  const repo = getRepository();
  const thread = await repo.getThread(threadId);
  if (!thread || thread.brandId !== ctx.brand.id) return { error: "Conversation not found." };
  const body = String(formData.get("body") ?? "").trim();
  if (!body) return { error: "Note cannot be empty." };
  await repo.addThreadNote({ threadId, authorId: ctx.user.id, body });
  revalidatePath(`/inbox/${threadId}`);
  return { error: null };
}

// ── Suppression ───────────────────────────────────────────────
export async function addSuppressionAction(formData: FormData): Promise<{ error: string | null }> {
  await requireEmailAdmin();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const reason = String(formData.get("reason") ?? "manual");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter a valid email address." };
  await getRepository().addSuppression({
    brandId: (await requireActionContext()).brand.id,
    emailAddress: email, reason: (["unsubscribe", "hard_bounce", "complaint", "manual", "invalid"].includes(reason) ? reason : "manual") as never,
    source: "manual",
  });
  revalidatePath("/suppression");
  return { error: null };
}

export async function removeSuppressionAction(id: string): Promise<{ error: string | null }> {
  const ctx = await requireEmailAdmin();
  // removeSuppression is now brand-scoped (id AND brand_id) - without this,
  // any admin could unsuppress ANY brand's blocked address by guessing or
  // reusing a suppression id, silently re-enabling outreach to a contact
  // who bounced, complained, or unsubscribed from a completely different
  // business's campaigns.
  await getRepository().removeSuppression(id, ctx.brand.id);
  revalidatePath("/suppression");
  return { error: null };
}

export async function sendNowAction(recipientId: string): Promise<{ error: string | null }> {
  const ctx = await requireEmailAdmin();
  if (!isOutboundSendingEnabled()) return { error: OUTBOUND_PAUSED_MESSAGE };
  const repo = getRepository();
  const recipient = await repo.getRecipient(recipientId);
  if (!recipient) return { error: "Recipient not found." };
  const campaign = await repo.getCampaign(recipient.campaignId);
  if (!campaign || campaign.brandId !== ctx.brand.id) return { error: "Campaign not found." };
  const brief = await repo.getContactBrief(recipient.contactId);
  if (!brief?.email) return { error: "Contact has no email address." };
  const result = await sendCampaignStep(recipient, campaign, {
    id: recipient.contactId, email: brief.email, fullName: brief.fullName, title: brief.title,
    companyId: brief.companyId, companyName: brief.companyName, industry: brief.industry, country: brief.country, website: brief.website,
    emailStatus: brief.emailStatus,
  });
  revalidatePath(`/campaigns/${campaign.id}`);
  return { error: result.ok ? null : `Not sent: ${result.skipped}` };
}
