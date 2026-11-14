/**
 * Cc/Bcc, Reply All, and Forward (Phase 4, item #3) — confirmed absent in
 * the original review.
 *
 * Covers, on in-memory SQLite, mocked SMTP adapter, no real network I/O:
 *  1. Replying with explicit Cc/Bcc actually sends them to the provider
 *     and records them on the stored message.
 *  2. "Reply all" computes Cc from the original message's own To+Cc,
 *     excluding the primary recipient and our own mailbox - it is not
 *     just "whatever the user typed."
 *  3. A suppressed address in Cc/Bcc is silently dropped (not sent, not
 *     stored) rather than blocking the whole reply, and is reported back
 *     so the caller knows - the primary `to` suppression check (already
 *     fixed in a prior phase) is untouched.
 *  4. Forwarding a message sends to the new recipient with no In-Reply-To
 *     (a new conversation, not a continuation) and the body contains the
 *     original sender/subject/body as a quoted block.
 *  5. Forwarding threads onto an existing open conversation with the new
 *     recipient if one already exists, rather than creating a duplicate.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { encryptSecrets } from "@/server/email/crypto";
import type { EmailMailbox } from "@/server/email/types";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";
process.env.SESSION_SECRET ||= "test-secret-0123456789abcdef";

const sendMock = vi.fn(async (_mail: Record<string, unknown>) => ({ providerMessageId: "mock-id" }));
vi.mock("@/server/email/adapters", () => ({
  getAdapter: () => ({ send: sendMock, test: vi.fn(), capabilities: {} }),
  setTokenRotationHook: vi.fn(),
}));

let fakeUserId = "";
let fakeBrandId = "";
vi.mock("@/server/auth/session", () => ({
  getSessionUser: async () => ({ id: fakeUserId, email: "test@internal.example", name: "Test" }),
  getActiveBrandId: async () => fakeBrandId,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

let repo: SqliteRepository;
let soleyId: string;
let mailbox: EmailMailbox;

async function makeMailbox(brandId: string, address: string): Promise<EmailMailbox> {
  const id = await repo.createMailbox({
    brandId, name: "Test mailbox", emailAddress: address, provider: "smtp",
    providerConfig: { smtp_host: "mail.example.com", smtp_port: 587, smtp_security: "starttls" },
    sendingStatus: "active", authStatus: "untested", health: "untested",
    dailyLimit: 0, hourlyLimit: 0, timezone: "UTC",
  });
  await repo.setMailboxSecrets(id, encryptSecrets({ smtp_password: "secret" }));
  return (await repo.getMailbox(id))!;
}

function formData(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  ({ soleyId } = await seedBrands(repo));
  mailbox = await makeMailbox(soleyId, "sales@soleyb2b.com");
  fakeUserId = await repo.createUser("test@internal.example", "Test", "unused-hash");
  await repo.addMembership(fakeUserId, soleyId, "admin");
  fakeBrandId = soleyId;
});

afterEach(() => { sendMock.mockClear(); });

describe("Cc/Bcc and Reply All (0018)", () => {
  it("sends and records explicit Cc/Bcc on a reply", async () => {
    const threadId = await repo.createThread({
      brandId: soleyId, mailboxId: mailbox.id, contactId: null, companyId: null,
      campaignId: null, recipientId: null, subject: "Ccbcc test", status: "open",
      assignedTo: null, starred: false, needsAttention: false, isRead: true, lastMessageAt: new Date().toISOString(),
    });
    await repo.createMessage({
      brandId: soleyId, mailboxId: mailbox.id, threadId, campaignId: null, recipientId: null,
      direction: "inbound", fromAddress: "primary@example.com", toAddresses: [mailbox.emailAddress],
      ccAddresses: [], bccAddresses: [], subject: "Ccbcc test", bodyText: "hello",
      rfcMessageId: "<in-1@example.com>", inReplyTo: null, referencesIds: [],
      aiClassification: null, aiConfidence: null, aiSummary: null, aiRecommendedAction: null, classifiedAt: null,
    });

    const { replyToThreadAction } = await import("@/server/email-actions");
    const r = await replyToThreadAction(threadId, formData({
      body: "Here's the info.", cc: "cc-person@example.com", bcc: "bcc-person@example.com",
    }));
    expect(r.error).toBeNull();

    const sendArgs = sendMock.mock.calls[0]![0] as any;
    expect(sendArgs.cc).toEqual(["cc-person@example.com"]);
    expect(sendArgs.bcc).toEqual(["bcc-person@example.com"]);

    const messages = await repo.listMessages(threadId);
    const sent = messages.find((m) => m.direction === "outbound")!;
    expect(sent.ccAddresses).toEqual(["cc-person@example.com"]);
    expect(sent.bccAddresses).toEqual(["bcc-person@example.com"]);
  });

  it("Reply All computes Cc from the original message's own To+Cc, excluding the primary recipient and our mailbox", async () => {
    const threadId = await repo.createThread({
      brandId: soleyId, mailboxId: mailbox.id, contactId: null, companyId: null,
      campaignId: null, recipientId: null, subject: "Reply all test", status: "open",
      assignedTo: null, starred: false, needsAttention: false, isRead: true, lastMessageAt: new Date().toISOString(),
    });
    await repo.createMessage({
      brandId: soleyId, mailboxId: mailbox.id, threadId, campaignId: null, recipientId: null,
      direction: "inbound", fromAddress: "primary@example.com",
      toAddresses: [mailbox.emailAddress, "other-to@example.com"],
      ccAddresses: ["someone-cced@example.com"], bccAddresses: [],
      subject: "Reply all test", bodyText: "hello everyone",
      rfcMessageId: "<in-2@example.com>", inReplyTo: null, referencesIds: [],
      aiClassification: null, aiConfidence: null, aiSummary: null, aiRecommendedAction: null, classifiedAt: null,
    });

    const { replyToThreadAction } = await import("@/server/email-actions");
    const r = await replyToThreadAction(threadId, formData({ body: "Thanks all.", replyAll: "on" }));
    expect(r.error).toBeNull();

    const sendArgs = sendMock.mock.calls[0]![0] as any;
    // to = primary@example.com (the inbound sender); cc = everyone else from
    // the original To+Cc, minus the primary and minus our own mailbox.
    expect(sendArgs.to).toBe("primary@example.com");
    expect(new Set(sendArgs.cc)).toEqual(new Set(["other-to@example.com", "someone-cced@example.com"]));
  });

  it("drops a suppressed Cc/Bcc address silently (not sent, not stored) and reports it back", async () => {
    const threadId = await repo.createThread({
      brandId: soleyId, mailboxId: mailbox.id, contactId: null, companyId: null,
      campaignId: null, recipientId: null, subject: "Suppressed cc test", status: "open",
      assignedTo: null, starred: false, needsAttention: false, isRead: true, lastMessageAt: new Date().toISOString(),
    });
    await repo.createMessage({
      brandId: soleyId, mailboxId: mailbox.id, threadId, campaignId: null, recipientId: null,
      direction: "inbound", fromAddress: "primary2@example.com", toAddresses: [mailbox.emailAddress],
      ccAddresses: [], bccAddresses: [], subject: "Suppressed cc test", bodyText: "hi",
      rfcMessageId: "<in-3@example.com>", inReplyTo: null, referencesIds: [],
      aiClassification: null, aiConfidence: null, aiSummary: null, aiRecommendedAction: null, classifiedAt: null,
    });
    await repo.addSuppression({ brandId: soleyId, emailAddress: "blocked-cc@example.com", reason: "unsubscribe", source: "test" });

    const { replyToThreadAction } = await import("@/server/email-actions");
    const r = await replyToThreadAction(threadId, formData({
      body: "Reply body here.", cc: "blocked-cc@example.com,ok-cc@example.com",
    }));
    expect(r.error).toBeNull();
    expect(r.suppressedCcBcc).toEqual(["blocked-cc@example.com"]);

    const sendArgs = sendMock.mock.calls[0]![0] as any;
    expect(sendArgs.cc).toEqual(["ok-cc@example.com"]);
    const messages = await repo.listMessages(threadId);
    const sent = messages.find((m) => m.direction === "outbound")!;
    expect(sent.ccAddresses).toEqual(["ok-cc@example.com"]);
  });
});

describe("Forward (0018)", () => {
  it("forwards a message to someone new with no In-Reply-To and a quoted original", async () => {
    const threadId = await repo.createThread({
      brandId: soleyId, mailboxId: mailbox.id, contactId: null, companyId: null,
      campaignId: null, recipientId: null, subject: "Forward source", status: "open",
      assignedTo: null, starred: false, needsAttention: false, isRead: true, lastMessageAt: new Date().toISOString(),
    });
    const { id: originalId } = await repo.createMessage({
      brandId: soleyId, mailboxId: mailbox.id, threadId, campaignId: null, recipientId: null,
      direction: "inbound", fromAddress: "original-sender@example.com", toAddresses: [mailbox.emailAddress],
      ccAddresses: [], bccAddresses: [], subject: "Forward source", bodyText: "The original content.",
      rfcMessageId: "<in-fwd-1@example.com>", inReplyTo: null, referencesIds: [],
      aiClassification: null, aiConfidence: null, aiSummary: null, aiRecommendedAction: null, classifiedAt: null,
    });

    const { forwardMessageAction } = await import("@/server/email-actions");
    const r = await forwardMessageAction(originalId, formData({ to: "new-recipient@example.com", note: "FYI, see below." }));
    expect(r.error).toBeNull();
    expect(r.threadId).toBeDefined();
    expect(r.threadId).not.toBe(threadId); // genuinely new conversation

    const sendArgs = sendMock.mock.calls[0]![0] as any;
    expect(sendArgs.to).toBe("new-recipient@example.com");
    expect(sendArgs.headers["In-Reply-To"]).toBeUndefined();
    expect(sendArgs.subject).toBe("Fwd: Forward source");
    expect(sendArgs.text).toContain("FYI, see below.");
    expect(sendArgs.text).toContain("original-sender@example.com");
    expect(sendArgs.text).toContain("The original content.");

    const newThreadMessages = await repo.listMessages(r.threadId!);
    expect(newThreadMessages[0]!.inReplyTo).toBeNull();
    expect(newThreadMessages[0]!.referencesIds).toEqual([]);
  });

  it("forwarding twice to the same new contact reuses the same thread, not a duplicate", async () => {
    const sourceThreadId = await repo.createThread({
      brandId: soleyId, mailboxId: mailbox.id, contactId: null, companyId: null,
      campaignId: null, recipientId: null, subject: "Forward source 2", status: "open",
      assignedTo: null, starred: false, needsAttention: false, isRead: true, lastMessageAt: new Date().toISOString(),
    });
    const { id: originalId } = await repo.createMessage({
      brandId: soleyId, mailboxId: mailbox.id, threadId: sourceThreadId, campaignId: null, recipientId: null,
      direction: "inbound", fromAddress: "src2@example.com", toAddresses: [mailbox.emailAddress],
      ccAddresses: [], bccAddresses: [], subject: "Forward source 2", bodyText: "content 2",
      rfcMessageId: "<in-fwd-2@example.com>", inReplyTo: null, referencesIds: [],
      aiClassification: null, aiConfidence: null, aiSummary: null, aiRecommendedAction: null, classifiedAt: null,
    });

    // Approve a real contact for the new recipient address first, so the
    // "existing open thread for this contact" lookup has something to find.
    const company = await repo.insertCompany({
      canonicalName: "dup fwd co " + Math.random(), displayName: "Dup Fwd Co", normalizedDomain: null,
      website: null, countryCode: "KE", industry: "Machinery", description: null, buyerType: null, buyingSignal: null,
    });
    await repo.upsertBrandCompany({ brandId: soleyId, companyId: company.id, status: "approved", fitScore: null, confidence: null, scoreExplanation: null, flags: [], notes: null });
    const src = await repo.insertSource({ provider: "manual", sourceUrl: `https://s.example/${Math.random()}`, title: "t", sourceType: "manual_entry", usageRights: null, jobId: null });
    await repo.createContact({
      brandId: soleyId, companyId: company.id, fullName: "Dup Fwd Target", role: null, department: null,
      profileUrl: null, email: "dup-fwd-target@example.com", emailStatus: "found", emailSourceId: null,
      verificationProvider: null, verifiedAt: null, influence: null, confidence: "medium", sourceId: src.id, reviewStatus: "approved",
    });

    const { forwardMessageAction } = await import("@/server/email-actions");
    const r1 = await forwardMessageAction(originalId, formData({ to: "dup-fwd-target@example.com" }));
    const r2 = await forwardMessageAction(originalId, formData({ to: "dup-fwd-target@example.com" }));
    expect(r1.error).toBeNull();
    expect(r2.error).toBeNull();
    expect(r2.threadId).toBe(r1.threadId); // reused, not a new thread
  });
});
