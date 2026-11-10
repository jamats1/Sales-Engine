import { getRepository } from "@/server/db";
import { decryptSecrets } from "./crypto";
import { getAdapter, setTokenRotationHook } from "./adapters";
import { classifyReply } from "./ai";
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
      needsAttention: false, lastMessageAt: new Date().toISOString(),
    });
    return { threadId, recipientId: null, campaignId: null, contactId: contact.id, companyId: contact.companyId };
  }

  // 3. New unlinked thread (kept in the workspace inbox).
  const threadId = await repo.createThread({
    brandId: mailbox.brandId, mailboxId: mailbox.id, contactId: null, companyId: null,
    campaignId: null, recipientId: null, subject: msg.subject, status: "open",
    assignedTo: null, starred: false, needsAttention: false,
    lastMessageAt: new Date().toISOString(),
  });
  return { threadId, recipientId: null, campaignId: null, contactId: null, companyId: null };
}

/** One inbound message → thread, message row, AI classification, lead effects. */
export async function ingestInbound(
  mailbox: EmailMailbox,
  msg: {
    rfcMessageId: string; fromAddress: string; toAddresses: string[];
    subject: string; bodyText: string; inReplyTo: string | null;
    references: string[]; date: string;
  },
): Promise<{ ingested: boolean; classification?: AiClassification }> {
  const repo = getRepository();
  // Ignore echoes of our own outbound mail (some providers deliver a copy of
  // sent mail back to the same mailbox, especially when sender == recipient).
  if (msg.fromAddress.trim().toLowerCase() === mailbox.emailAddress.trim().toLowerCase()) {
    return { ingested: false };
  }
  const existing = await repo.getMessageByRfc(mailbox.id, msg.rfcMessageId);
  if (existing) return { ingested: false };

  const target = await resolveThread(mailbox, msg);
  const { id: messageId } = await repo.createMessage({
    brandId: mailbox.brandId, mailboxId: mailbox.id, threadId: target.threadId,
    campaignId: target.campaignId, recipientId: target.recipientId,
    direction: "inbound", fromAddress: msg.fromAddress, toAddresses: msg.toAddresses,
    subject: msg.subject, bodyText: msg.bodyText, rfcMessageId: msg.rfcMessageId,
    inReplyTo: msg.inReplyTo, referencesIds: msg.references,
    aiClassification: null, aiConfidence: null, aiSummary: null,
    aiRecommendedAction: null, classifiedAt: null,
  });
  await repo.addEvent({ brandId: mailbox.brandId, messageId, type: "replied", provider: mailbox.provider, payload: {} });

  const campaign = target.campaignId ? await repo.getCampaign(target.campaignId) : null;
  const ai = await classifyReply({
    fromAddress: msg.fromAddress, subject: msg.subject, bodyText: msg.bodyText,
    campaignOffering: campaign?.offering ?? null,
  });
  await repo.setMessageAi(messageId, {
    aiClassification: ai.classification, aiConfidence: ai.confidence,
    aiSummary: ai.summary, aiRecommendedAction: ai.recommendedAction,
    classifiedAt: new Date().toISOString(),
  });

  const attention = ["positive_interest", "rfq", "meeting_request", "negotiation", "catalogue_request", "needs_review"].includes(ai.classification);
  await repo.updateThread(target.threadId, {
    lastMessageAt: msg.date, needsAttention: attention,
    ...(target.contactId ? { contactId: target.contactId } : {}),
    ...(target.companyId ? { companyId: target.companyId } : {}),
  });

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
      const { messages, nextCursor } = await adapter.receiveSince(cursor);
      for (const m of messages) {
        const r = await ingestInbound(mailbox, m);
        if (r.ingested) fetched++;
      }
      await repo.setSyncCursor(mailbox.id, nextCursor);
      await repo.updateMailbox(mailbox.id, { lastSyncAt: new Date().toISOString(), health: "ok" });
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
