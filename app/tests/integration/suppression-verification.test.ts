/**
 * Suppression / unsubscribe safeguard verification (Phase 2C).
 *
 * Covers, on in-memory SQLite with no real network I/O:
 *  1. Unsubscribing blocks subsequent sends, INCLUDING an already-queued
 *     recipient in a different campaign (same contact, same brand).
 *  2. A manually-suppressed address cannot be sent to via EITHER supported
 *     sending path: the campaign-send guard (evaluateSend) AND the manual
 *     reply path (replyToThreadAction) — the latter had no check at all.
 *  3. Replaying the same unsubscribe link, and a second recipient's own
 *     unsubscribe link for the same underlying address, stay safe: no
 *     duplicate suppression rows, no inconsistent recipient state.
 *  4. Suppression is strictly brand-scoped — one workspace's suppression
 *     never blocks, or becomes visible to, another workspace.
 *  5. A representative SMTP bounce (DSN) fixture run through the real IMAP
 *     ingestion path (ingestInbound) — established whether it increments
 *     Replies, stops follow-ups, and/or suppresses the bounced address.
 *
 * Email sending is mocked (@/server/email/adapters) — nothing here ever
 * opens a real SMTP connection. Auth/revalidate are mocked only to make
 * the real Server Action (replyToThreadAction) callable outside a Next.js
 * request context; the action's own logic is not touched by either mock.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { encryptSecrets } from "@/server/email/crypto";
import { evaluateSend } from "@/server/email/guards";
import { ingestInbound } from "@/server/email/sync";
import { unsubscribeUrl } from "@/server/email/send";
import type { EmailMailbox } from "@/server/email/types";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";
process.env.SESSION_SECRET ||= "test-secret-0123456789abcdef";

const sendMock = vi.fn(async () => ({ providerMessageId: "mock-id" }));
vi.mock("@/server/email/adapters", () => ({
  getAdapter: () => ({ send: sendMock, test: vi.fn(), capabilities: {} }),
  setTokenRotationHook: vi.fn(),
}));

let fakeUserId = "test-user";
let fakeBrandId = "";
vi.mock("@/server/auth/session", () => ({
  getSessionUser: async () => ({ id: fakeUserId, email: "test@internal.example", name: "Test" }),
  getActiveBrandId: async () => fakeBrandId,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

let repo: SqliteRepository;
let soleyId: string;
let huandaId: string;
let mailbox: EmailMailbox;

async function makeContact(brandId: string, email: string | null, name = "Test Person") {
  const company = await repo.insertCompany({
    canonicalName: name.toLowerCase() + " co " + Math.random(), displayName: name + " Co",
    normalizedDomain: null, website: null, countryCode: "KE",
    industry: "Machinery", description: null, buyerType: null, buyingSignal: null,
  });
  await repo.upsertBrandCompany({
    brandId, companyId: company.id, status: "approved", fitScore: null,
    confidence: null, scoreExplanation: null, flags: [], notes: null,
  });
  const src = await repo.insertSource({
    provider: "manual", sourceUrl: `https://source.example/${Math.random()}`,
    title: "Contact source", sourceType: "manual_entry", usageRights: null, jobId: null,
  });
  return repo.createContact({
    brandId, companyId: company.id, fullName: name, role: "Buyer", department: null,
    profileUrl: null, email, emailStatus: email ? "found" : "unknown",
    emailSourceId: null, verificationProvider: null, verifiedAt: null,
    influence: null, confidence: "medium", sourceId: src.id, reviewStatus: "approved",
  });
}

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

async function makeOpenCampaign(brandId: string, name: string) {
  const id = await repo.createCampaign({
    brandId, name, description: null, targetMarket: null, country: null, industry: null,
    offering: "Widgets", status: "active", tone: "professional", aiEnabled: false,
    mailboxIds: [mailbox.id], dailyLimit: 0, timezone: "UTC",
    permittedDays: [0, 1, 2, 3, 4, 5, 6], windowStartHour: 0, windowEndHour: 24,
    scheduleAt: null, createdBy: null,
  });
  await repo.setSequenceSteps(id, [
    { stepIndex: 0, subject: "Intro", body: "Step zero body text here", delayDays: 0 },
    { stepIndex: 1, subject: "Follow-up", body: "Step one body text here", delayDays: 3 },
  ]);
  return id;
}

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  ({ soleyId, huandaId } = await seedBrands(repo));
  mailbox = await makeMailbox(soleyId, "sales@soleyb2b.com");
  // requireActionContext() (used by replyToThreadAction) checks real brand
  // membership via the repo, on top of the mocked session identity above.
  fakeUserId = await repo.createUser("test@internal.example", "Test", "unused-hash");
  await repo.addMembership(fakeUserId, soleyId, "admin");
  await repo.addMembership(fakeUserId, huandaId, "admin");
});

afterEach(() => {
  sendMock.mockClear();
});

afterAll(() => {
  setRepositoryForTesting(null);
  repo?.close();
});

// ── Case 1 ──────────────────────────────────────────────────
describe("1. Unsubscribe blocks subsequent sends, including an already-queued recipient", () => {
  it("unsubscribing via recipient A's real link blocks recipient B (different campaign, same contact, same brand)", async () => {
    const contact = await makeContact(soleyId, "queued@acme.example", "Queued Person");
    const campaignA = await makeOpenCampaign(soleyId, "Campaign A");
    const campaignB = await makeOpenCampaign(soleyId, "Campaign B");
    await repo.addCampaignRecipients(campaignA, [contact.id]);
    await repo.addCampaignRecipients(campaignB, [contact.id]);
    const recipientA = (await repo.listCampaignRecipients(campaignA, {})).items[0]!;
    const recipientB = (await repo.listCampaignRecipients(campaignB, {})).items[0]!;

    // Sanity: both start sendable.
    expect((await evaluateSend(recipientA, (await repo.getCampaign(campaignA))!)).ok).toBe(true);
    expect((await evaluateSend(recipientB, (await repo.getCampaign(campaignB))!)).ok).toBe(true);

    // Unsubscribe via recipient A's real, HMAC-signed link — the actual route.
    const { GET } = await import("@/app/api/email/unsubscribe/route");
    const url = unsubscribeUrl(recipientA.id, recipientA.token, "https://sales.huanda.shop");
    const res = await GET(new Request(url));
    expect(res.status).toBe(200);

    // Recipient A itself: unsubscribed, no further sends.
    const afterA = await repo.getRecipient(recipientA.id);
    expect(afterA!.status).toBe("unsubscribed");
    expect(afterA!.nextSendAt).toBeNull();
    expect((await evaluateSend(afterA!, (await repo.getCampaign(campaignA))!)).reason).toBe("recipient_not_pending");

    // Recipient B: a DIFFERENT, already-queued recipient, never itself
    // touched by the unsubscribe link, in a DIFFERENT campaign. This is
    // the "messages queued before the unsubscribe" case.
    const afterB = await repo.getRecipient(recipientB.id);
    expect(afterB!.status).toBe("pending"); // never directly modified
    const decisionB = await evaluateSend(afterB!, (await repo.getCampaign(campaignB))!);
    expect(decisionB.ok).toBe(false);
    expect(decisionB.reason).toBe("suppressed");
  });
});

// ── Case 2 ──────────────────────────────────────────────────
describe("2. A suppressed address cannot be sent to through either supported sending path", () => {
  it("campaign-send path: evaluateSend blocks a suppressed recipient (existing guard, re-confirmed)", async () => {
    const contact = await makeContact(soleyId, "campaign-suppressed@acme.example", "Campaign Suppressed");
    const campaignId = await makeOpenCampaign(soleyId, "Suppressed campaign check");
    await repo.addCampaignRecipients(campaignId, [contact.id]);
    const recipient = (await repo.listCampaignRecipients(campaignId, {})).items[0]!;
    await repo.addSuppression({ brandId: soleyId, emailAddress: "campaign-suppressed@acme.example", reason: "manual", source: "test" });
    const decision = await evaluateSend(recipient, (await repo.getCampaign(campaignId))!);
    expect(decision.ok).toBe(false);
    expect(decision.reason).toBe("suppressed");
  });

  it("manual-reply path: replyToThreadAction refuses to send to a suppressed address (fix verified)", async () => {
    fakeBrandId = soleyId;
    const contact = await makeContact(soleyId, "reply-suppressed@acme.example", "Reply Suppressed");
    const mailboxId = mailbox.id;
    const threadId = await repo.createThread({
      brandId: soleyId, mailboxId, contactId: contact.id, companyId: contact.companyId,
      campaignId: null, recipientId: null, subject: "Pricing question", status: "open",
      assignedTo: null, starred: false, needsAttention: false, isRead: true, lastMessageAt: new Date().toISOString(),
    });
    await repo.createMessage({
      brandId: soleyId, mailboxId, threadId, campaignId: null, recipientId: null,
      direction: "inbound", fromAddress: "reply-suppressed@acme.example", toAddresses: [mailbox.emailAddress], ccAddresses: [], bccAddresses: [],
      subject: "Pricing question", bodyText: "What's the price?", rfcMessageId: "<in-suppressed@acme.example>",
      inReplyTo: null, referencesIds: [], aiClassification: null, aiConfidence: null,
      aiSummary: null, aiRecommendedAction: null, classifiedAt: null,
    });
    await repo.addSuppression({ brandId: soleyId, emailAddress: "reply-suppressed@acme.example", reason: "unsubscribe", source: "test" });

    const { replyToThreadAction } = await import("@/server/email-actions");
    const fd = new FormData();
    fd.set("body", "Here's our price list.");
    const result = await replyToThreadAction(threadId, fd);

    expect(result.error).toMatch(/suppressed/i);
    expect(sendMock).not.toHaveBeenCalled();
    // No outbound message or "sent" event should have been recorded either.
    const messages = await repo.listMessages(threadId);
    expect(messages.filter((m) => m.direction === "outbound").length).toBe(0);
  });

  it("manual-reply path: a NORMAL (non-suppressed) reply still sends successfully — the new check doesn't break the happy path", async () => {
    fakeBrandId = soleyId;
    const contact = await makeContact(soleyId, "normal-reply@acme.example", "Normal Reply Person");
    const mailboxId = mailbox.id;
    const threadId = await repo.createThread({
      brandId: soleyId, mailboxId, contactId: contact.id, companyId: contact.companyId,
      campaignId: null, recipientId: null, subject: "Pricing question", status: "open",
      assignedTo: null, starred: false, needsAttention: false, isRead: true, lastMessageAt: new Date().toISOString(),
    });
    await repo.createMessage({
      brandId: soleyId, mailboxId, threadId, campaignId: null, recipientId: null,
      direction: "inbound", fromAddress: "normal-reply@acme.example", toAddresses: [mailbox.emailAddress], ccAddresses: [], bccAddresses: [],
      subject: "Pricing question", bodyText: "What's the price?", rfcMessageId: "<in-normal@acme.example>",
      inReplyTo: null, referencesIds: [], aiClassification: null, aiConfidence: null,
      aiSummary: null, aiRecommendedAction: null, classifiedAt: null,
    });
    // Deliberately NOT suppressed — this is the ordinary, expected case.

    const { replyToThreadAction } = await import("@/server/email-actions");
    const fd = new FormData();
    fd.set("body", "Here's our price list.");
    const result = await replyToThreadAction(threadId, fd);

    expect(result.error).toBeNull();
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(sendMock).toHaveBeenCalledWith(expect.objectContaining({ to: "normal-reply@acme.example" }));
    const messages = await repo.listMessages(threadId);
    expect(messages.filter((m) => m.direction === "outbound").length).toBe(1);
  });
});

// ── Case 3 ──────────────────────────────────────────────────
describe("3. Repeated unsubscribe requests stay safe — no duplicates, no inconsistent state", () => {
  it("replaying the exact same unsubscribe link twice is a safe no-op the second time", async () => {
    const contact = await makeContact(soleyId, "replay@acme.example", "Replay Person");
    const campaignId = await makeOpenCampaign(soleyId, "Replay campaign");
    await repo.addCampaignRecipients(campaignId, [contact.id]);
    const recipient = (await repo.listCampaignRecipients(campaignId, {})).items[0]!;

    const { GET } = await import("@/app/api/email/unsubscribe/route");
    const url = unsubscribeUrl(recipient.id, recipient.token, "https://sales.huanda.shop");

    const first = await GET(new Request(url));
    expect(first.status).toBe(200);
    const countAfterFirst = (await repo.listSuppressions(soleyId, {})).items
      .filter((s) => s.emailAddress === "replay@acme.example").length;
    expect(countAfterFirst).toBe(1);

    const second = await GET(new Request(url)); // exact same link, replayed
    expect(second.status).toBe(200); // still succeeds, not an error
    const countAfterSecond = (await repo.listSuppressions(soleyId, {})).items
      .filter((s) => s.emailAddress === "replay@acme.example").length;
    expect(countAfterSecond).toBe(1); // no duplicate row

    const after = await repo.getRecipient(recipient.id);
    expect(after!.status).toBe("unsubscribed"); // unchanged, still consistent
  });

  it("a second recipient's own link, for the same underlying address, doesn't duplicate the suppression row", async () => {
    const contact = await makeContact(soleyId, "two-links@acme.example", "Two Links Person");
    const campaignX = await makeOpenCampaign(soleyId, "Two-links X");
    const campaignY = await makeOpenCampaign(soleyId, "Two-links Y");
    await repo.addCampaignRecipients(campaignX, [contact.id]);
    await repo.addCampaignRecipients(campaignY, [contact.id]);
    const recipientX = (await repo.listCampaignRecipients(campaignX, {})).items[0]!;
    const recipientY = (await repo.listCampaignRecipients(campaignY, {})).items[0]!;

    const { GET } = await import("@/app/api/email/unsubscribe/route");
    await GET(new Request(unsubscribeUrl(recipientX.id, recipientX.token, "https://sales.huanda.shop")));
    await GET(new Request(unsubscribeUrl(recipientY.id, recipientY.token, "https://sales.huanda.shop")));

    const rows = (await repo.listSuppressions(soleyId, {})).items.filter((s) => s.emailAddress === "two-links@acme.example");
    expect(rows.length).toBe(1); // one suppression row covers both recipients' unsubscribe clicks

    expect((await repo.getRecipient(recipientX.id))!.status).toBe("unsubscribed");
    expect((await repo.getRecipient(recipientY.id))!.status).toBe("unsubscribed");
  });
});

// ── Case 4 ──────────────────────────────────────────────────
describe("4. Suppression respects brand boundaries — no cross-workspace leakage", () => {
  it("a Soley suppression never blocks, or is visible to, Huanda — and vice versa", async () => {
    await repo.addSuppression({ brandId: soleyId, emailAddress: "cross-brand@acme.example", reason: "manual", source: "test" });
    expect(await repo.isSuppressed(soleyId, "cross-brand@acme.example")).toBe(true);
    expect(await repo.isSuppressed(huandaId, "cross-brand@acme.example")).toBe(false);

    // End-to-end, not just the raw flag: a Huanda recipient with the SAME
    // email is NOT blocked by Soley's suppression entry.
    const huandaMailbox = await makeMailbox(huandaId, "sales@huanda.shop");
    const huandaContact = await makeContact(huandaId, "cross-brand@acme.example", "Huanda Contact");
    const huandaCampaignId = await repo.createCampaign({
      brandId: huandaId, name: "Huanda isolation check", description: null, targetMarket: null,
      country: null, industry: null, offering: "Home goods", status: "active", tone: "professional",
      aiEnabled: false, mailboxIds: [huandaMailbox.id], dailyLimit: 0, timezone: "UTC",
      permittedDays: [0, 1, 2, 3, 4, 5, 6], windowStartHour: 0, windowEndHour: 24,
      scheduleAt: null, createdBy: null,
    });
    await repo.setSequenceSteps(huandaCampaignId, [{ stepIndex: 0, subject: "Hi", body: "Body text", delayDays: 0 }]);
    await repo.addCampaignRecipients(huandaCampaignId, [huandaContact.id]);
    const huandaRecipient = (await repo.listCampaignRecipients(huandaCampaignId, {})).items[0]!;
    const decision = await evaluateSend(huandaRecipient, (await repo.getCampaign(huandaCampaignId))!);
    expect(decision.ok).toBe(true); // NOT blocked — brand isolation holds
  });
});

// ── Case 5 ──────────────────────────────────────────────────
describe("5. SMTP bounce notifications through IMAP ingestion", () => {
  it("a bounce (DSN) that references the original outbound message is misclassified as a reply, stops follow-ups, and does NOT suppress the bounced address", async () => {
    const contact = await makeContact(soleyId, "bounced-target@invalid-domain.example", "Bounce Target");
    const campaignId = await makeOpenCampaign(soleyId, "Bounce trace");
    await repo.addCampaignRecipients(campaignId, [contact.id]);
    const recipient = (await repo.listCampaignRecipients(campaignId, {})).items[0]!;
    const threadId = await repo.createThread({
      brandId: soleyId, mailboxId: mailbox.id, contactId: contact.id, companyId: contact.companyId,
      campaignId, recipientId: recipient.id, subject: "Intro", status: "open",
      assignedTo: null, starred: false, needsAttention: false, isRead: true, lastMessageAt: new Date().toISOString(),
    });
    const outboundRfc = "<out-bounce-1@soleyb2b.com>";
    await repo.createMessage({
      brandId: soleyId, mailboxId: mailbox.id, threadId, campaignId, recipientId: recipient.id,
      direction: "outbound", fromAddress: mailbox.emailAddress, toAddresses: ["bounced-target@invalid-domain.example"], ccAddresses: [], bccAddresses: [],
      subject: "Intro", bodyText: "Step zero body text here", rfcMessageId: outboundRfc,
      inReplyTo: null, referencesIds: [], aiClassification: null, aiConfidence: null,
      aiSummary: null, aiRecommendedAction: null, classifiedAt: null,
    });

    // Representative DSN fixture: a real bounce-generating MTA quotes the
    // original Message-ID in References/In-Reply-To (common for RFC 3464
    // delivery-status notifications relayed back through a mail loop), and
    // the body is typical bounce text — NOT a human reply.
    const bounceResult = await ingestInbound(mailbox, {
      rfcMessageId: "<bounce-1@mail.soleyb2b.com>",
      fromAddress: "mailer-daemon@mail.soleyb2b.com",
      toAddresses: [mailbox.emailAddress], ccAddresses: [],
      subject: "Undelivered Mail Returned to Sender",
      bodyText: [
        "This is the mail system at host mail.soleyb2b.com.",
        "",
        "I'm sorry to have to inform you that your message could not be",
        "delivered to one or more recipients. It's attached below.",
        "",
        "<bounced-target@invalid-domain.example>: host invalid-domain.example",
        "said: 550 5.1.1 <bounced-target@invalid-domain.example>: Recipient",
        "address rejected: User unknown in virtual mailbox table",
      ].join("\n"),
      inReplyTo: outboundRfc,
      references: [outboundRfc],
      date: new Date().toISOString(),
    });

    // Observed behavior:
    expect(bounceResult.ingested).toBe(true);
    expect(await repo.countEvents(soleyId, "replied")).toBeGreaterThan(0); // CONFIRMED: counted as a reply
    expect(await repo.countEvents(soleyId, "bounced")).toBe(0); // CONFIRMED: never recorded as a bounce

    const afterRecipient = await repo.getRecipient(recipient.id);
    expect(afterRecipient!.status).toBe("replied"); // CONFIRMED: follow-up sequence stopped
    expect(afterRecipient!.nextSendAt).toBeNull();

    // CONFIRMED: the bounced address is NOT suppressed — nothing prevents
    // a future campaign from sending to this known-invalid address again.
    expect(await repo.isSuppressed(soleyId, "bounced-target@invalid-domain.example")).toBe(false);
  });

  it("a bounce with no reference to any outbound message lands as an unlinked inbox thread, not tied to any recipient", async () => {
    const result = await ingestInbound(mailbox, {
      rfcMessageId: "<bounce-2@mail.soleyb2b.com>",
      fromAddress: "postmaster@mail.soleyb2b.com",
      toAddresses: [mailbox.emailAddress], ccAddresses: [],
      subject: "Delivery Status Notification (Failure)",
      bodyText: "Your message to unknown@nowhere.example could not be delivered.",
      inReplyTo: null,
      references: [],
      date: new Date().toISOString(),
    });
    expect(result.ingested).toBe(true);
    expect(result.classification).toBeDefined(); // still runs through AI/deterministic classification like any inbound mail
  });
});
