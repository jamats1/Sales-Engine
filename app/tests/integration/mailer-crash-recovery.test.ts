/**
 * Mailer crash-recovery guard (Phase 2H shutdown-safety review).
 *
 * sendCampaignStep calls the SMTP adapter, then writes three separate DB
 * records (message, "sent" event, recipient status). A process killed
 * between a successful SMTP send and the last of those writes leaves the
 * recipient looking exactly like one that was never sent ("pending",
 * currentStep unchanged) — a naive retry would re-send the real email.
 *
 * This file proves the fix: the step's Message-ID is deterministic from
 * (recipient, currentStep), so a retry checks for an existing message
 * under that ID before calling the adapter again, and completes the
 * bookkeeping instead of resending when one is found.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { encryptSecrets } from "@/server/email/crypto";
import { sendCampaignStep } from "@/server/email/send";
import type { EmailMailbox } from "@/server/email/types";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";
process.env.SESSION_SECRET ||= "test-secret-0123456789abcdef";

const sendMock = vi.fn(async () => ({ providerMessageId: "mock-id" }));
vi.mock("@/server/email/adapters", () => ({
  getAdapter: () => ({ send: sendMock, test: vi.fn(), capabilities: {} }),
  setTokenRotationHook: vi.fn(),
}));

let repo: SqliteRepository;
let soleyId: string;
let mailbox: EmailMailbox;

async function makeContact(email: string, name: string) {
  const company = await repo.insertCompany({
    canonicalName: name.toLowerCase() + " co " + Math.random(), displayName: name + " Co",
    normalizedDomain: null, website: null, countryCode: "KE",
    industry: "Machinery", description: null, buyerType: null, buyingSignal: null,
  });
  await repo.upsertBrandCompany({
    brandId: soleyId, companyId: company.id, status: "approved", fitScore: null,
    confidence: null, scoreExplanation: null, flags: [], notes: null,
  });
  const src = await repo.insertSource({
    provider: "manual", sourceUrl: `https://source.example/${Math.random()}`,
    title: "Contact source", sourceType: "manual_entry", usageRights: null, jobId: null,
  });
  return repo.createContact({
    brandId: soleyId, companyId: company.id, fullName: name, role: "Buyer", department: null,
    profileUrl: null, email, emailStatus: "found",
    emailSourceId: null, verificationProvider: null, verifiedAt: null,
    influence: null, confidence: "medium", sourceId: src.id, reviewStatus: "approved",
  });
}

async function makeCampaign(name: string, steps: { stepIndex: number; subject: string; body: string; delayDays: number }[]) {
  const id = await repo.createCampaign({
    brandId: soleyId, name, description: null, targetMarket: null, country: null, industry: null,
    offering: "Widgets", status: "active", tone: "professional", aiEnabled: false,
    mailboxIds: [mailbox.id], dailyLimit: 0, timezone: "UTC",
    permittedDays: [0, 1, 2, 3, 4, 5, 6], windowStartHour: 0, windowEndHour: 24,
    scheduleAt: null, createdBy: null,
  });
  await repo.setSequenceSteps(id, steps);
  return id;
}

function contactArg(contact: Awaited<ReturnType<typeof makeContact>>) {
  return {
    id: contact.id, email: contact.email, fullName: contact.fullName, title: contact.role,
    companyName: null, industry: null, country: null, website: null,
  };
}

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  ({ soleyId } = await seedBrands(repo));
  const mailboxId = await repo.createMailbox({
    brandId: soleyId, name: "Test mailbox", emailAddress: "sales@soleyb2b.com", provider: "smtp",
    providerConfig: { smtp_host: "mail.example.com", smtp_port: 587, smtp_security: "starttls" },
    sendingStatus: "active", authStatus: "untested", health: "untested",
    dailyLimit: 0, hourlyLimit: 0, timezone: "UTC",
  });
  await repo.setMailboxSecrets(mailboxId, encryptSecrets({ smtp_password: "secret" }));
  mailbox = (await repo.getMailbox(mailboxId))!;
});

afterEach(() => {
  sendMock.mockClear();
});

afterAll(() => {
  setRepositoryForTesting(null);
  repo?.close();
});

describe("crash recovery: a message already recorded under this step's deterministic ID is never re-sent", () => {
  it("normal path: first send calls the adapter exactly once and advances the recipient", async () => {
    const contact = await makeContact("normal@acme.example", "Normal Person");
    const campaignId = await makeCampaign("Normal send", [
      { stepIndex: 0, subject: "Intro", body: "Step zero body", delayDays: 0 },
      { stepIndex: 1, subject: "Follow-up", body: "Step one body", delayDays: 3 },
    ]);
    await repo.addCampaignRecipients(campaignId, [contact.id]);
    const recipient = (await repo.listCampaignRecipients(campaignId, {})).items[0]!;
    const campaign = (await repo.getCampaign(campaignId))!;

    const result = await sendCampaignStep(recipient, campaign, contactArg(contact));

    expect(result.ok).toBe(true);
    expect(sendMock).toHaveBeenCalledTimes(1);
    const after = await repo.getRecipient(recipient.id);
    expect(after!.status).toBe("pending"); // step 1 exists, so re-queued for it
    expect(after!.currentStep).toBe(1);
    expect(after!.sentCount).toBe(1);
  });

  it("crash recovery: a pre-existing message under this exact step's Message-ID is detected and the adapter is NOT called again", async () => {
    const contact = await makeContact("crashed@acme.example", "Crashed Person");
    const campaignId = await makeCampaign("Crash recovery", [
      { stepIndex: 0, subject: "Intro", body: "Step zero body", delayDays: 0 },
      { stepIndex: 1, subject: "Follow-up", body: "Step one body", delayDays: 3 },
    ]);
    await repo.addCampaignRecipients(campaignId, [contact.id]);
    const recipient = (await repo.listCampaignRecipients(campaignId, {})).items[0]!;
    const campaign = (await repo.getCampaign(campaignId))!;

    // Simulate: a prior worker process already sent this exact step over
    // SMTP (so a message exists under the deterministic rfc id) and was
    // killed before updateRecipient ran — the recipient row is untouched,
    // still "pending" at currentStep 0, exactly as if nothing happened.
    const rfcId = `<ai-sales-${recipient.id}-${recipient.currentStep}@soleyb2b.com>`;
    const threadId = await repo.createThread({
      brandId: soleyId, mailboxId: mailbox.id, contactId: contact.id, companyId: contact.companyId,
      campaignId, recipientId: recipient.id, subject: "Intro", status: "open",
      assignedTo: null, starred: false, needsAttention: false, isRead: true, lastMessageAt: new Date().toISOString(),
    });
    await repo.createMessage({
      brandId: soleyId, mailboxId: mailbox.id, threadId, campaignId, recipientId: recipient.id,
      direction: "outbound", fromAddress: mailbox.emailAddress, toAddresses: [contact.email!], ccAddresses: [], bccAddresses: [],
      subject: "Intro", bodyText: "Step zero body", rfcMessageId: rfcId,
      inReplyTo: null, referencesIds: [], aiClassification: null, aiConfidence: null,
      aiSummary: null, aiRecommendedAction: null, classifiedAt: null,
    });
    expect((await repo.getRecipient(recipient.id))!.status).toBe("pending");
    expect((await repo.getRecipient(recipient.id))!.currentStep).toBe(0);

    const result = await sendCampaignStep(recipient, campaign, contactArg(contact));

    // The retry must NOT place a second real call to the SMTP adapter.
    expect(sendMock).not.toHaveBeenCalled();
    expect(result.ok).toBe(true);

    // But bookkeeping still finishes — the recipient advances exactly as
    // it would have if the original attempt's last write had succeeded.
    const after = await repo.getRecipient(recipient.id);
    expect(after!.status).toBe("pending");
    expect(after!.currentStep).toBe(1);
    expect(after!.sentCount).toBe(1);

    // No duplicate message row was created either.
    const messages = await repo.listMessages(threadId);
    expect(messages.filter((m) => m.direction === "outbound").length).toBe(1);
  });

  it("a recipient with no pre-existing message still sends normally (the guard only skips a genuine match)", async () => {
    const contact = await makeContact("control@acme.example", "Control Person");
    const campaignId = await makeCampaign("Control", [{ stepIndex: 0, subject: "Intro", body: "Body", delayDays: 0 }]);
    await repo.addCampaignRecipients(campaignId, [contact.id]);
    const recipient = (await repo.listCampaignRecipients(campaignId, {})).items[0]!;
    const campaign = (await repo.getCampaign(campaignId))!;

    const result = await sendCampaignStep(recipient, campaign, contactArg(contact));
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(true);
  });
});
