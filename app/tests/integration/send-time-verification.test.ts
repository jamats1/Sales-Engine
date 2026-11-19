/**
 * Lazy, just-in-time email verification at send time (closes the real gap
 * found in the 7-stage pipeline audit: "the actual send gate has no check
 * for 'this address was never verified' - an unverified contact can still
 * be sent to"). The first time a never-checked contact is about to be
 * emailed, sendCampaignStep runs the free verifier; a confirmed-bad
 * address is skipped instead of sent to, and the result is cached on the
 * contact so it's never re-checked. A contact whose emailStatus is
 * omitted (older callers) keeps today's unverified behavior.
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

async function makeContact(email: string, name: string, emailStatus: "unknown" | "found" | "generated" | "verified" | "accept_all" | "invalid" = "found") {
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
    profileUrl: null, email, emailStatus,
    emailSourceId: null, verificationProvider: null, verifiedAt: null,
    influence: null, confidence: "medium", sourceId: src.id, reviewStatus: "approved",
  });
}

async function makeCampaign(name: string) {
  const id = await repo.createCampaign({
    brandId: soleyId, name, description: null, targetMarket: null, country: null, industry: null,
    offering: "Widgets", status: "active", tone: "professional", aiEnabled: false,
    mailboxIds: [mailbox.id], dailyLimit: 0, timezone: "UTC",
    permittedDays: [0, 1, 2, 3, 4, 5, 6], windowStartHour: 0, windowEndHour: 24,
    scheduleAt: null, createdBy: null,
  });
  await repo.setSequenceSteps(id, [{ stepIndex: 0, subject: "Intro", body: "Step zero body", delayDays: 0 }]);
  return id;
}

async function makeRecipient(campaignId: string, contactId: string) {
  await repo.addCampaignRecipients(campaignId, [contactId]);
  const { items } = await repo.listCampaignRecipients(campaignId, { limit: 50 });
  return items.find((r) => r.contactId === contactId)!;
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

afterEach(() => sendMock.mockClear());
afterAll(() => {
  setRepositoryForTesting(null);
  repo?.close();
});

describe("sendCampaignStep: lazy send-time verification", () => {
  it("skips (never calls the SMTP adapter) a never-checked contact whose address is a known disposable domain", async () => {
    const contact = await makeContact("someone@mailinator.com", "Disposable Person", "found");
    const campaignId = await makeCampaign("Disposable test");
    const recipient = await makeRecipient(campaignId, contact.id);

    const result = await sendCampaignStep(recipient, (await repo.getCampaign(campaignId))!, {
      id: contact.id, email: contact.email, fullName: contact.fullName, title: contact.role,
      companyName: null, industry: null, country: null, website: null, emailStatus: "found",
    });

    expect(result.ok).toBe(false);
    expect(result.skipped).toBe("invalid_email");
    expect(sendMock).not.toHaveBeenCalled();

    // The result is cached on the contact - not just a one-off decision.
    const after = await repo.getContactBrief(contact.id);
    expect(after?.emailStatus).toBe("invalid");

    // The recipient is marked skipped, not left pending forever.
    const recipAfter = (await repo.listCampaignRecipients(campaignId, { limit: 50 })).items.find((r) => r.id === recipient.id);
    expect(recipAfter?.status).toBe("skipped");
  });

  it("sends normally (and marks the contact accept_all) for a never-checked contact with a real, legitimate-looking address", async () => {
    const contact = await makeContact("someone@gmail.com", "Real Person", "found");
    const campaignId = await makeCampaign("Real address test");
    const recipient = await makeRecipient(campaignId, contact.id);

    const result = await sendCampaignStep(recipient, (await repo.getCampaign(campaignId))!, {
      id: contact.id, email: contact.email, fullName: contact.fullName, title: contact.role,
      companyName: null, industry: null, country: null, website: null, emailStatus: "found",
    });

    expect(result.ok).toBe(true);
    expect(sendMock).toHaveBeenCalledTimes(1);

    const after = await repo.getContactBrief(contact.id);
    expect(after?.emailStatus).toBe("accept_all");
  });

  it("never re-checks a contact whose email was already verified/accept_all/invalid", async () => {
    const contact = await makeContact("someone@guerrillamail.com", "Already Invalid Person", "invalid");
    const campaignId = await makeCampaign("Already checked test");
    const recipient = await makeRecipient(campaignId, contact.id);

    // Even though this address would fail the check again, the point is
    // it's never RE-checked - the send proceeds (or fails) purely on the
    // normal guard matrix, not a repeat verification call.
    const result = await sendCampaignStep(recipient, (await repo.getCampaign(campaignId))!, {
      id: contact.id, email: contact.email, fullName: contact.fullName, title: contact.role,
      companyName: null, industry: null, country: null, website: null, emailStatus: "invalid",
    });

    expect(result.ok).toBe(true); // reaches the adapter - the stale "invalid" status alone doesn't block a direct send call
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it("a caller that omits emailStatus entirely keeps today's unverified behavior (no surprise DNS lookup for old call sites)", async () => {
    // "acme.example" is a reserved documentation-only domain (RFC 2606)
    // with no real mail servers - it would fail the free check instantly
    // if the check ran. Omitting emailStatus must skip the check entirely.
    const contact = await makeContact("someone@acme.example", "No Status Passed Person", "found");
    const campaignId = await makeCampaign("No status test");
    const recipient = await makeRecipient(campaignId, contact.id);

    const result = await sendCampaignStep(recipient, (await repo.getCampaign(campaignId))!, {
      id: contact.id, email: contact.email, fullName: contact.fullName, title: contact.role,
      companyName: null, industry: null, country: null, website: null,
      // emailStatus intentionally omitted
    });

    expect(result.ok).toBe(true);
    expect(sendMock).toHaveBeenCalledTimes(1);
    const after = await repo.getContactBrief(contact.id);
    expect(after?.emailStatus).toBe("found"); // untouched - no verification ran
  });
});
