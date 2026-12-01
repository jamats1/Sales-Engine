import { createHmac } from "node:crypto";
import { getEnv } from "@/env";
import { getRepository } from "@/server/db";
import type { EmailStatus } from "@/server/db/types";
import { decryptSecrets } from "./crypto";
import { getAdapter, setTokenRotationHook } from "./adapters";
import { evaluateSend, personalize, classifySendError, type PersonalizationContext } from "./guards";
import { getSignatureForMailbox, buildOutboundHtml, buildOutboundText, UNSUBSCRIBE_HTML_TOKEN } from "./signatures";
import type { EmailCampaign, EmailCampaignRecipient } from "./types";
import type { MailboxSecrets } from "./types";

/** HMAC-signed unsubscribe URL (no login required; token is the capability). */
export function unsubscribeUrl(recipientId: string, token: string, origin?: string): string {
  return `${origin ?? ""}/api/email/unsubscribe?r=${recipientId}&t=${token}&s=${signUnsubscribe(recipientId, token)}`;
}

export function signUnsubscribe(recipientId: string, token: string): string {
  return createHmac("sha256", getEnv().SESSION_SECRET).update(`${recipientId}.${token}`).digest("hex").slice(0, 24);
}

/**
 * Picks the catalog link a recipient should see in {{catalog_url}}: the
 * first one whose industryTag matches the recipient's own industry
 * (case-insensitive substring, either direction - "home organization" vs
 * "home-organization retailer" both match), else the brand's one marked
 * default, else null (never fabricates a link). Reads once per send - the
 * list is tiny and brand-scoped, no caching needed.
 */
/** Lowercase, and collapse any run of non-letter/digit characters to a
 *  single space, so "Home-Organization" / "home organization" / "home_org
 *  anization" all compare equal - loose matching, not fuzzy/unpredictable. */
function normalizeForMatch(s: string): string {
  return s.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export async function resolveCatalogUrl(brandId: string, industry: string | null | undefined): Promise<string | null> {
  const links = await getRepository().listCatalogLinks(brandId);
  if (links.length === 0) return null;
  if (industry) {
    const needle = normalizeForMatch(industry);
    const match = links.find((l) => {
      if (!l.industryTag) return false;
      const tag = normalizeForMatch(l.industryTag);
      return needle.includes(tag) || tag.includes(needle);
    });
    if (match) return match.url;
  }
  return links.find((l) => l.isDefault)?.url ?? null;
}

/**
 * A real person's name always has at least two space-separated words
 * (first + last). Several research providers fall back to deriving a
 * "name" from an email's local part when no real name is found on the
 * page (team-page.ts) - some of those are tagged "(role address)" by that
 * provider's own GENERIC_LOCALS keyword list, but that list only covers
 * common English words (info/sales/support/...) and misses plenty of real
 * ones (trade@, dpo@, suppliers@, and non-English ones like kundservice@,
 * foretagskund@, vieprivee@). Rather than chase an ever-growing,
 * language-specific keyword list, this checks the one thing that's
 * actually reliable regardless of language: a role-address-derived "name"
 * is always a single token, never two. Falls back to a neutral "there"
 * rather than literally greeting a company by its inbox address
 * ("Hi Trade," / "Hi Kundservice,").
 */
export function resolveFirstName(fullName: string | null): string | null {
  if (!fullName) return null;
  const trimmed = fullName.trim();
  const looksLikePerson = /\s/.test(trimmed) && !trimmed.includes("(role address)");
  return looksLikePerson ? trimmed.split(/\s+/)[0]! : "there";
}

export function verifyUnsubscribe(recipientId: string, token: string, sig: string): boolean {
  const expected = signUnsubscribe(recipientId, token);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(sig, "utf8");
  return a.length === b.length && createHmac("sha256", getEnv().SESSION_SECRET).update(a).digest().equals(createHmac("sha256", getEnv().SESSION_SECRET).update(b).digest());
}

// Wire OAuth token rotation persistence once (module load).
let rotationHookSet = false;
function ensureRotationHook() {
  if (rotationHookSet) return;
  rotationHookSet = true;
  setTokenRotationHook(async (mailboxId, tokens) => {
    const repo = getRepository();
    const enc = await repo.getMailboxSecrets(mailboxId);
    if (!enc) return;
    const current = decryptSecrets(enc) as MailboxSecrets;
    const next = { ...current, ...tokens } as MailboxSecrets;
    const { encryptSecrets } = await import("./crypto");
    await repo.setMailboxSecrets(mailboxId, encryptSecrets(next as Record<string, unknown>));
  });
}

export interface SendOneResult {
  ok: boolean;
  skipped?: string;
  messageId?: string;
}

/** delayDays = "wait N days before this step". Exported for unit testing. */
export function computeNextSendAt(now: Date, nextStepDelayDays: number): string {
  return new Date(now.getTime() + nextStepDelayDays * 86_400_000).toISOString();
}

/**
 * Advance the recipient's sequence state and mailbox health after a step's
 * message has been durably recorded (either just now, or recovered below).
 * Must run exactly once per step: it increments sentCount/currentStep, so
 * it is only ever called while the recipient is still at the step whose
 * send it is finishing.
 */
async function advanceAfterSend(
  repo: ReturnType<typeof getRepository>,
  recipient: EmailCampaignRecipient,
  campaign: EmailCampaign,
  mailboxId: string,
  messageId: string,
): Promise<SendOneResult> {
  const steps = await repo.listSequenceSteps(campaign.id);
  const nextStep = steps.find((s) => s.stepIndex === recipient.currentStep + 1);
  const now = new Date();
  // delayDays means "wait N days BEFORE this step", so the next send is
  // scheduled by the NEXT step's delay — not the one just sent.
  const nextAt = nextStep
    ? computeNextSendAt(now, nextStep.delayDays)
    : null;
  await repo.updateRecipient(recipient.id, {
    status: nextStep ? "pending" : "sent",
    currentStep: nextStep ? recipient.currentStep + 1 : recipient.currentStep,
    sentCount: recipient.sentCount + 1,
    nextSendAt: nextAt,
    lastEventAt: now.toISOString(),
  });
  await repo.updateMailbox(mailboxId, { health: "ok", authStatus: "ok" });
  return { ok: true, messageId };
}

/**
 * Send the recipient's current sequence step.
 *
 * NOT fully idempotent by status alone: a successful SMTP send is followed
 * by three separate writes (createMessage, addEvent, updateRecipient), and
 * the recipient's status stays "pending" until the last of them completes.
 * A crash anywhere in that span leaves a "pending" row that looks exactly
 * like one that was never sent.
 *
 * The real guard against resending in that window is below: this step's
 * Message-ID is deterministic from (recipient, currentStep), so a retry
 * checks for a message already recorded under that exact ID before calling
 * the SMTP adapter again. If found, the email already went out — the retry
 * only finishes the bookkeeping, it does not send a second copy.
 *
 * This closes the gap from the moment createMessage's row is durably
 * written through updateRecipient. It does NOT close two earlier, narrower
 * windows, both ending before any row exists to check against: (a) a crash
 * during the SMTP call itself, before we know whether the remote server
 * accepted it at all — bounded by the adapter's own socket timeout, not
 * instant; and (b) the brief gap between adapter.send() resolving
 * successfully and createMessage's INSERT actually committing — one DB
 * write's latency, not seconds. Neither is closeable without two-phase
 * commit with the SMTP server, which no mailer does. Both are real,
 * smaller residual windows, not eliminated by this function.
 */
export async function sendCampaignStep(
  recipient: EmailCampaignRecipient,
  campaign: EmailCampaign,
  contact: {
    id: string; email: string | null; fullName: string | null; title: string | null;
    companyId?: string | null; companyName: string | null; industry: string | null; country: string | null; website: string | null;
    emailStatus?: EmailStatus;
  },
  opts: { origin?: string; mailboxId?: string; force?: boolean } = {},
): Promise<SendOneResult> {
  const repo = getRepository();
  ensureRotationHook();

  const decision = await evaluateSend(recipient, campaign, {
    mailbox: opts.mailboxId ? await repo.getMailbox(opts.mailboxId) : null,
    companyId: contact.companyId ?? null,
  });
  if (!decision.ok) return { ok: false, skipped: decision.reason };
  const { mailbox, step } = decision;

  const to = contact.email?.trim().toLowerCase();
  if (!to) {
    await repo.updateRecipient(recipient.id, { status: "skipped", lastEventAt: new Date().toISOString() });
    return { ok: false, skipped: "no_contact_email" };
  }

  // Lazy, just-in-time verification: the first time (and only the first
  // time - emailStatus persists) a contact who was never checked is about
  // to actually be emailed, run the free verifier. A confirmed-bad address
  // (disposable, malformed, no mail servers) is skipped rather than sent
  // to - sending to a known-dead address is exactly what damages sender
  // reputation. A check that fails to resolve (e.g. a DNS timeout) fails
  // OPEN - an inconclusive check is never treated as evidence of badness.
  // `emailStatus` must be EXPLICITLY passed to opt in - both real callers
  // (email-worker.ts, sendNowAction) do; a caller that omits it (e.g. an
  // older test fixture) keeps today's unverified behavior rather than
  // silently gaining a real DNS lookup it didn't ask for.
  if (contact.emailStatus && ["unknown", "found", "generated"].includes(contact.emailStatus)) {
    try {
      const { FreeVerifyProvider } = await import("@/server/contacts/providers/free-verify");
      const result = await new FreeVerifyProvider().verifyEmail(to);
      await repo.applyEmailVerification(campaign.brandId, contact.id, result);
      if (result.status === "invalid") {
        await repo.updateRecipient(recipient.id, { status: "skipped", lastEventAt: new Date().toISOString() });
        return { ok: false, skipped: "invalid_email" };
      }
    } catch {
      // Check failed to complete (network/DNS issue) - proceed with the
      // send unverified rather than block on an inconclusive result.
    }
  }

  const enc = await repo.getMailboxSecrets(mailbox!.id);
  if (!enc) {
    await repo.updateMailbox(mailbox!.id, { authStatus: "error", health: "error" });
    return { ok: false, skipped: "missing_credentials" };
  }
  const secrets = decryptSecrets(enc) as MailboxSecrets;

  const ctx: PersonalizationContext = {
    firstName: resolveFirstName(contact.fullName),
    fullName: contact.fullName, title: contact.title,
    companyName: contact.companyName, industry: contact.industry,
    country: contact.country, website: contact.website,
    unsubscribeUrl: unsubscribeUrl(recipient.id, recipient.token, opts.origin),
    catalogUrl: await resolveCatalogUrl(campaign.brandId, contact.industry),
  };
  const subject = personalize(step!.subject, ctx);
  const body = personalize(step!.body, ctx);
  // HTML gets the token in place of the real URL - buildOutboundHtml turns
  // it into a real "Unsubscribe" link after escaping, instead of the raw,
  // long tracking URL showing up as plain text. The plain-text part keeps
  // the real URL (unchanged, via `body` above) - plain text has no links.
  const bodyForHtml = personalize(step!.body, ctx, UNSUBSCRIBE_HTML_TOKEN);
  const rfcId = `<ai-sales-${recipient.id}-${recipient.currentStep}@${mailbox!.emailAddress.split("@")[1] ?? "local"}>`;

  // Crash recovery: this exact step's Message-ID is deterministic. If a
  // message under this ID already exists for this mailbox, the SMTP send
  // for this step already succeeded in a prior attempt that was killed
  // before the recipient's status advanced — finish the bookkeeping, do
  // not call the SMTP adapter again.
  const alreadySent = await repo.getMessageByRfc(mailbox!.id, rfcId);
  if (alreadySent) {
    return advanceAfterSend(repo, recipient, campaign, mailbox!.id, alreadySent.id);
  }

  // Thread: reuse existing thread for this recipient, else create one.
  let threadId: string;
  const existingThreads = await repo.listThreads(campaign.brandId, { status: "open", limit: 50 });
  const thread = existingThreads.items.find((t) => t.recipientId === recipient.id) ?? null;
  if (thread) {
    threadId = thread.id;
  } else {
    threadId = await repo.createThread({
      brandId: campaign.brandId, mailboxId: mailbox!.id, contactId: contact.id,
      companyId: null, campaignId: campaign.id, recipientId: recipient.id,
      subject, status: "open", assignedTo: null, starred: false,
      needsAttention: false, isRead: true, // we sent it - nothing unread yet
      lastMessageAt: new Date().toISOString(),
    });
  }

  try {
    // Signature is selected by the campaign's ACTUAL SENDING MAILBOX, not
    // whoever is logged in, and composed into the MIME message here only —
    // `body` (stored below, and reused on retry) never contains it.
    const signature = getSignatureForMailbox(mailbox!.emailAddress);
    const adapter = getAdapter(mailbox!, secrets);
    const { providerMessageId } = await adapter.send({
      to, subject, text: buildOutboundText(body, signature),
      html: buildOutboundHtml(bodyForHtml, signature, ctx.unsubscribeUrl),
      headers: {
        "Message-ID": rfcId, "X-AI-Sales-Campaign": campaign.id, "X-AI-Sales-Recipient": recipient.id,
        // Gmail/Yahoo/Outlook show their own one-click "Unsubscribe" button
        // only when this header is present - mail without it is scored as
        // more spam-like for cold/bulk sends, independent of SPF/DKIM/DMARC.
        "List-Unsubscribe": `<mailto:${mailbox!.emailAddress}?subject=unsubscribe>, <${ctx.unsubscribeUrl}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    });

    const { id: messageId } = await repo.createMessage({
      brandId: campaign.brandId, mailboxId: mailbox!.id, threadId,
      campaignId: campaign.id, recipientId: recipient.id,
      direction: "outbound", fromAddress: mailbox!.emailAddress,
      toAddresses: [to], ccAddresses: [], bccAddresses: [], subject, bodyText: body,
      rfcMessageId: rfcId, inReplyTo: null, referencesIds: [],
      aiClassification: null, aiConfidence: null, aiSummary: null,
      aiRecommendedAction: null, classifiedAt: null,
    });
    await repo.addEvent({ brandId: campaign.brandId, messageId, type: "sent", provider: mailbox!.provider, payload: { providerMessageId } });

    return advanceAfterSend(repo, recipient, campaign, mailbox!.id, messageId);
  } catch (err) {
    const { message, authLike } = classifySendError(err);
    await repo.updateMailbox(mailbox!.id, authLike
      ? { authStatus: "error", health: "error" }
      : { health: "degraded" });
    await repo.addEvent({ brandId: campaign.brandId, messageId: null, type: "failed", provider: mailbox!.provider, payload: { error: message, recipientId: recipient.id } });
    return { ok: false, skipped: `send_error:${message.slice(0, 60)}` };
  }
}

/** Advance a campaign to "active" only when launch invariants hold. A
 *  campaign with no generic sequence steps can still launch if it has at
 *  least one approved personalized draft — see findPersonalizedStep in
 *  guards.ts. */
export async function canLaunchCampaign(campaign: EmailCampaign): Promise<{ ok: boolean; reasons: string[] }> {
  const repo = getRepository();
  const reasons: string[] = [];
  const steps = await repo.listSequenceSteps(campaign.id);
  const approvedDrafts = await repo.listPersonalizedEmailDrafts(campaign.brandId, { campaignId: campaign.id, reviewStatus: "approved" });
  if (!steps.length && approvedDrafts.length === 0) reasons.push("Add at least one sequence step, or approve at least one personalized draft.");
  const recipients = await repo.listCampaignRecipients(campaign.id, { limit: 1 });
  if (!recipients.total) reasons.push("Add at least one recipient.");
  const mailboxes = await repo.listMailboxes(campaign.brandId);
  const usable = mailboxes.filter((m) => campaign.mailboxIds.includes(m.id) && m.sendingStatus === "active");
  if (!usable.length) reasons.push("Select at least one active mailbox.");
  for (const m of usable) {
    if (!(await repo.getMailboxSecrets(m.id))) reasons.push(`Mailbox ${m.emailAddress} has no stored credentials.`);
  }
  return { ok: reasons.length === 0, reasons };
}
