import { getRepository } from "@/server/db";
import { decryptSecrets } from "./crypto";
import { getAdapter, setTokenRotationHook } from "./adapters";
import { classifyReply } from "./ai";
import { createOrAdvanceOpportunityFromReply } from "@/server/pipeline/opportunities";
import type { ParsedDsn } from "./bounce";
import type { AiClassification, EmailMailbox, MailboxSecrets } from "./types";

/**
 * Inbound synchronization + AI classification (Phase 3/4).
 * - Pulls inbound mail via the mailbox adapter (IMAP today; API/OAuth
 *   inbound arrives through webhooks into the same ingestion path).
 * - Threads by References/In-Reply-To → known outbound Message-ID, then by
 *   sender contact, then creates a new thread.
 * - Idempotent per (mailbox, RFC Message-ID).
 * - A classified reply sets the recipient to "replied" → follow-ups stop.
 */
setTokenRotationHook(async (mailboxId, tokens) => {
  const repo = getRepository();
  const enc = await repo.getMailboxSecrets(mailboxId);
  if (!enc) return;
  const current = decryptSecrets(enc) as MailboxSecrets;
  const { encryptSecrets } = await import("./crypto");
  await repo.setMailboxSecrets(mailboxId, encryptSecrets({ ...current, ...tokens } as Record<string, unknown>));
});

async function resolveThread(mailbox: EmailMailbox, msg: {
  fromAddress: string; inReplyTo: string | null; references: string[]; subject: string;
}): Promise<{ threadId: string; recipientId: string | null; campaignId: string | null; contactId: string | null; companyId: string | null }> {
  const repo = getRepository();

  // 1. Reply to one of our outbound messages (headers win).
  const candidates = [msg.inReplyTo, ...msg.references].filter((x): x is string => !!x);
  for (const rfc of candidates) {
    const outbound = await repo.getMessageByRfc(mailbox.id, rfc);
    if (outbound) {
      return {
        threadId: outbound.threadId, recipientId: outbound.recipientId,
        campaignId: outbound.campaignId, contactId: outbound.campaignId ? null : null,
        companyId: null,
      };
    }
  }

  // 2. Known contact → open thread for that contact.
  const contact = await repo.findContactByEmail(mailbox.brandId, msg.fromAddress);
  if (contact) {
    const threads = await repo.listThreads(mailbox.brandId, { status: "open", limit: 100 });
    const t = threads.items.find((x) => x.contactId === contact.id) ?? null;
    if (t) return { threadId: t.id, recipientId: t.recipientId, campaignId: t.campaignId, contactId: contact.id, companyId: contact.companyId };
    const threadId = await repo.createThread({
      brandId: mailbox.brandId, mailboxId: mailbox.id, contactId: contact.id,
      companyId: contact.companyId, campaignId: null, recipientId: null,
      subject: msg.subject, status: "open", assignedTo: null, starred: false,
      needsAttention: false, isRead: false, lastMessageAt: new Date().toISOString(),
    });
    return { threadId, recipientId: null, campaignId: null, contactId: contact.id, companyId: contact.companyId };
  }

  // 3. New unlinked thread (kept in the workspace inbox).
  const threadId = await repo.createThread({
    brandId: mailbox.brandId, mailboxId: mailbox.id, contactId: null, companyId: null,
    campaignId: null, recipientId: null, subject: msg.subject, status: "open",
    assignedTo: null, starred: false, needsAttention: false, isRead: false,
    lastMessageAt: new Date().toISOString(),
  });
  return { threadId, recipientId: null, campaignId: null, contactId: null, companyId: null };
}

/**
 * Finds the real outbound message a bounce is about, using ONLY headers we
 * control (In-Reply-To/References against our own email_messages table) —
 * never the DSN's self-reported Final-Recipient, which is a claim from the
 * far end, not something we can trust on its own. Returns null if no
 * match is found; callers must not suppress or touch recipient state in
 * that case — an unmatched bounce is logged for a human, nothing more.
 */
async function resolveOutboundForBounce(mailbox: EmailMailbox, msg: { inReplyTo: string | null; references: string[] }) {
  const repo = getRepository();
  const candidates = [msg.inReplyTo, ...msg.references].filter((x): x is string => !!x);
  for (const rfc of candidates) {
    const outbound = await repo.getMessageByRfc(mailbox.id, rfc);
    if (outbound && outbound.direction === "outbound") return outbound;
  }
  return null;
}

/**
 * Handles a confirmed RFC 3464 delivery-status notification. Never treated
 * as a reply: no classifyReply() call, no "replied" event, no recipient
 * status transition to "replied". Suppression only happens when BOTH:
 *   (a) the DSN's own Status field is a permanent (5.x.x) failure, AND
 *   (b) we can tie it to a real outbound message we sent, via headers we
 *       control — never via the DSN's self-reported Final-Recipient.
 * A temporary/delayed DSN, or one we can't match to anything we sent, is
 * logged for visibility only — no suppression, no recipient-state change.
 */
async function ingestBounce(
  mailbox: EmailMailbox,
  msg: { rfcMessageId: string; fromAddress: string; toAddresses: string[]; ccAddresses?: string[]; subject: string; bodyText: string; inReplyTo: string | null; references: string[] },
  dsn: ParsedDsn,
): Promise<{ ingested: boolean; classification?: AiClassification; bounce: { permanent: boolean | null; matched: boolean } }> {
  const repo = getRepository();
  const outbound = await resolveOutboundForBounce(mailbox, msg);

  let threadId: string;
  let campaignId: string | null = null;
  let recipientId: string | null = null;
  if (outbound) {
    threadId = outbound.threadId;
    campaignId = outbound.campaignId;
    recipientId = outbound.recipientId;
  } else {
    threadId = await repo.createThread({
      brandId: mailbox.brandId, mailboxId: mailbox.id, contactId: null, companyId: null,
      campaignId: null, recipientId: null, subject: msg.subject, status: "open",
      assignedTo: null, starred: false, needsAttention: true, isRead: false,
      lastMessageAt: new Date().toISOString(),
    });
  }

  const { id: messageId } = await repo.createMessage({
    brandId: mailbox.brandId, mailboxId: mailbox.id, threadId, campaignId, recipientId,
    direction: "inbound", fromAddress: msg.fromAddress, toAddresses: msg.toAddresses, ccAddresses: msg.ccAddresses ?? [], bccAddresses: [],
    subject: msg.subject, bodyText: msg.bodyText, rfcMessageId: msg.rfcMessageId,
    inReplyTo: msg.inReplyTo, referencesIds: msg.references,
    // Reuses the existing "automated_response" classification rather than
    // inventing a new enum value — semantically correct (a DSN is a
    // machine-generated response, not a human one) and already treated as
    // non-attention-needing / cold everywhere the UI reads classification.
    aiClassification: "automated_response", aiConfidence: null, aiSummary: null,
    aiRecommendedAction: null, classifiedAt: new Date().toISOString(),
  });
  // The thread-creation branch above already starts isRead: false for a
  // brand-new bounce thread; this covers the other branch, where the
  // bounce lands on an existing (possibly already-read) thread.
  if (outbound) await repo.updateThread(threadId, { isRead: false });

  if (!outbound) {
    return { ingested: true, classification: "automated_response", bounce: { permanent: dsn.permanent, matched: false } };
  }

  // Trusted address: what WE recorded sending to, not the DSN's claim.
  const trustedAddress = outbound.toAddresses[0]?.trim().toLowerCase() ?? null;

  if (dsn.action === "failed" && dsn.permanent === true && trustedAddress) {
    await repo.addSuppression({
      brandId: mailbox.brandId, emailAddress: trustedAddress, reason: "hard_bounce", source: "imap_dsn",
    });
    await repo.addEvent({
      brandId: mailbox.brandId, messageId, type: "bounced", provider: mailbox.provider,
      payload: { dsnAction: dsn.action, dsnStatus: dsn.statusCode },
    });
    if (recipientId) {
      const recipient = await repo.getRecipient(recipientId);
      // Guard: only pending→bounced, mirroring the existing only-pending→
      // replied guard — never overwrite a state that already resolved.
      if (recipient && recipient.status === "pending") {
        await repo.updateRecipient(recipientId, { status: "bounced", nextSendAt: null, lastEventAt: new Date().toISOString() });
      }
    }
  }
  // Temporary (4.x.x) or unparsed-status failures, and "delayed" DSNs:
  // logged above via createMessage for visibility; no suppression, no
  // event, no recipient-state change — a transient failure must not
  // permanently block future sends.

  return {
    ingested: true,
    classification: "automated_response",
    bounce: { permanent: dsn.permanent, matched: true },
  };
}

/** One inbound message → thread, message row, AI classification, lead effects. */
export async function ingestInbound(
  mailbox: EmailMailbox,
  msg: {
    rfcMessageId: string; fromAddress: string; toAddresses: string[]; ccAddresses?: string[];
    subject: string; bodyText: string; inReplyTo: string | null;
    references: string[]; date: string; dsn?: ParsedDsn | null;
    attachments?: { filename: string; contentType: string; size: number; content: Buffer }[];
  },
): Promise<{ ingested: boolean; classification?: AiClassification; bounce?: { permanent: boolean | null; matched: boolean } }> {
  const repo = getRepository();
  // Ignore echoes of our own outbound mail (some providers deliver a copy of
  // sent mail back to the same mailbox, especially when sender == recipient).
  if (msg.fromAddress.trim().toLowerCase() === mailbox.emailAddress.trim().toLowerCase()) {
    return { ingested: false };
  }
  const existing = await repo.getMessageByRfc(mailbox.id, msg.rfcMessageId);
  if (existing) return { ingested: false };

  // The envelope-level DSN assertion alone (msg.dsn !== null) routes here —
  // never a subject-line/body guess — and never counts as a human reply,
  // even when the specific Action/Status fields below couldn't be parsed
  // (a malformed or truncated delivery-status part still trips this).
  if (msg.dsn) {
    return ingestBounce(mailbox, msg, msg.dsn);
  }

  const target = await resolveThread(mailbox, msg);
  const { id: messageId } = await repo.createMessage({
    brandId: mailbox.brandId, mailboxId: mailbox.id, threadId: target.threadId,
    campaignId: target.campaignId, recipientId: target.recipientId,
    direction: "inbound", fromAddress: msg.fromAddress, toAddresses: msg.toAddresses, ccAddresses: msg.ccAddresses ?? [], bccAddresses: [],
    subject: msg.subject, bodyText: msg.bodyText, rfcMessageId: msg.rfcMessageId,
    inReplyTo: msg.inReplyTo, referencesIds: msg.references,
    aiClassification: null, aiConfidence: null, aiSummary: null,
    aiRecommendedAction: null, classifiedAt: null,
  });
  await repo.addEvent({ brandId: mailbox.brandId, messageId, type: "replied", provider: mailbox.provider, payload: {} });
  for (const att of msg.attachments ?? []) {
    await repo.createAttachment({ messageId, filename: att.filename, contentType: att.contentType, sizeBytes: att.size, data: att.content });
  }

  const campaign = target.campaignId ? await repo.getCampaign(target.campaignId) : null;
  const ai = await classifyReply({
    fromAddress: msg.fromAddress, subject: msg.subject, bodyText: msg.bodyText,
    campaignOffering: campaign?.offering ?? null,
    brandId: mailbox.brandId,
  });
  await repo.setMessageAi(messageId, {
    aiClassification: ai.classification, aiConfidence: ai.confidence,
    aiSummary: ai.summary, aiRecommendedAction: ai.recommendedAction,
    classifiedAt: new Date().toISOString(),
  });

  const attention = ["positive_interest", "rfq", "meeting_request", "negotiation", "catalogue_request", "needs_review"].includes(ai.classification);
  await repo.updateThread(target.threadId, {
    lastMessageAt: msg.date, needsAttention: attention, isRead: false,
    ...(target.contactId ? { contactId: target.contactId } : {}),
    ...(target.companyId ? { companyId: target.companyId } : {}),
  });

  // Don't stop the sales workflow at a positive reply - a qualifying
  // classification creates or advances a real pipeline opportunity. Needs
  // a resolved buyer company; a reply from a contact we can't tie to a
  // company creates nothing (never guessed). Failure here must never
  // break reply ingestion itself - the reply is already safely recorded
  // and classified above regardless of what happens next.
  if (target.companyId) {
    try {
      await createOrAdvanceOpportunityFromReply(repo, mailbox.brandId, {
        buyerCompanyId: target.companyId,
        primaryContactId: target.contactId,
        classification: ai.classification,
        messageId,
        receivedAt: msg.date,
      });
    } catch (err) {
      console.error(`[sync] createOrAdvanceOpportunityFromReply failed for message ${messageId}:`, err instanceof Error ? err.message : err);
    }
  }

  // Replied → stop the sequence for this recipient (guard: only pending→replied).
  if (target.recipientId) {
    const recipient = await repo.getRecipient(target.recipientId);
    if (recipient && recipient.status === "pending") {
      await repo.updateRecipient(recipient.id, { status: "replied", nextSendAt: null, lastEventAt: new Date().toISOString() });
    }
  }
  return { ingested: true, classification: ai.classification };
}

/** Pull inbound mail for every receive-capable mailbox in a workspace. */
export async function syncMailboxes(brandId: string): Promise<{ scanned: number; fetched: number }> {
  const repo = getRepository();
  const mailboxes = (await repo.listMailboxes(brandId)).filter((m) => m.sendingStatus !== "disconnected");
  let scanned = 0, fetched = 0;
  for (const mailbox of mailboxes) {
    const enc = await repo.getMailboxSecrets(mailbox.id);
    if (!enc) continue;
    const adapter = getAdapter(mailbox, decryptSecrets(enc) as MailboxSecrets);
    if (!adapter.receiveSince) continue;
    scanned++;
    try {
      const cursor = (await repo.getSyncCursor(mailbox.id)) ?? "";
      const { messages, nextCursor, backlogRemaining } = await adapter.receiveSince(cursor);
      for (const m of messages) {
        const r = await ingestInbound(mailbox, m);
        if (r.ingested) fetched++;
      }
      await repo.setSyncCursor(mailbox.id, nextCursor);
      await repo.updateMailbox(mailbox.id, {
        lastSyncAt: new Date().toISOString(), health: "ok",
        syncBacklog: backlogRemaining ?? 0,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message.slice(0, 200) : "sync failed";
      const authLike = /auth|credential|token|login|535/i.test(message);
      await repo.updateMailbox(mailbox.id, authLike
        ? { authStatus: "expired", health: "error" }
        : { health: "degraded" });
    }
  }
  return { scanned, fetched };
}
