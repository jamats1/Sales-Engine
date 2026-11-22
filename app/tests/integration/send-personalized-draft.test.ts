/**
 * Phase 8.4 regression test for a real gap found while checking readiness
 * for "first controlled outreach": sendCampaignStep only ever read generic
 * sequence_steps, so an APPROVED personalized_email_drafts row (Phase 7 —
 * genuinely unique text per company) had no path into an actual send. All
 * 5 real Soley campaigns had zero sequence steps each, so none of them
 * could even be launched, let alone send the personalized drafts that had
 * actually been reviewed. findPersonalizedStep (guards.ts) bridges this:
 * for step 0 only, an approved draft for the recipient's company+campaign
 * is used as the step, with a guaranteed unsubscribe footer appended (the
 * stored draft text, written for the human-review queue, never contains
 * the {{unsubscribe_url}} token personalize() looks for).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { encryptSecrets } from "@/server/email/crypto";
import { sendCampaignStep, canLaunchCampaign } from "@/server/email/send";
import type { EmailMailbox } from "@/server/email/types";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";
process.env.SESSION_SECRET ||= "test-secret-0123456789abcdef";

const sendMock = vi.fn(async (_args: { subject: string; text: string; html: string; to: string; headers: Record<string, string> }) => ({ providerMessageId: "mock-id" }));
vi.mock("@/server/email/adapters", () => ({
  getAdapter: () => ({ send: sendMock, test: vi.fn(), capabilities: {} }),
  setTokenRotationHook: vi.fn(),
}));

let repo: SqliteRepository;
let soleyId: string;
let mailbox: EmailMailbox;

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
afterAll(() => { setRepositoryForTesting(null); repo?.close(); });

async function makeCompanyContact(label: string) {
  const company = await repo.insertCompany({
    canonicalName: `${label.toLowerCase()} ${Math.random()}`, displayName: `${label} Co`,
    normalizedDomain: null, website: null, countryCode: "ZA",
    industry: "Laboratory", description: null, buyerType: null, buyingSignal: null,
  });
  await repo.upsertBrandCompany({
    brandId: soleyId, companyId: company.id, status: "approved", fitScore: null,
    confidence: null, scoreExplanation: null, flags: [], notes: null,
  });
  const src = await repo.insertSource({ provider: "manual", sourceUrl: null, title: null, sourceType: "manual_entry", usageRights: null, jobId: null });
  const contact = await repo.createContact({
    brandId: soleyId, companyId: company.id, fullName: `${label} Contact`, role: "Buyer", department: null,
    profileUrl: null, email: `buyer@${label.toLowerCase()}.example.com`, emailStatus: "accept_all",
    emailSourceId: null, verificationProvider: null, verifiedAt: null,
    influence: null, confidence: "medium", sourceId: src.id, reviewStatus: "approved",
  });
  return { company, contact };
}

async function makeNoStepCampaign(name: string) {
  return repo.createCampaign({
    brandId: soleyId, name, description: null, targetMarket: null, country: null, industry: null,
    offering: "Lab equipment", status: "active", tone: "professional", aiEnabled: true,
    mailboxIds: [mailbox.id], dailyLimit: 0, timezone: "UTC",
    permittedDays: [0, 1, 2, 3, 4, 5, 6], windowStartHour: 0, windowEndHour: 24,
    scheduleAt: null, createdBy: null,
  });
}

async function makeRecipient(campaignId: string, contactId: string) {
  await repo.addCampaignRecipients(campaignId, [contactId]);
  const { items } = await repo.listCampaignRecipients(campaignId, { limit: 50 });
  return items.find((r) => r.contactId === contactId)!;
}

describe("sendCampaignStep: personalized-draft bridge", () => {
  it("canLaunchCampaign allows a campaign with zero sequence steps when it has an approved draft", async () => {
    const campaignId = await makeNoStepCampaign("Zero-step, has draft");
    const { company } = await makeCompanyContact("HasDraft");
    const draftId = await repo.createPersonalizedEmailDraft({
      brandId: soleyId, companyId: company.id, contactId: null, campaignId,
      subject: "A real personalized subject", body: "Real personalized body text.", basis: "test",
    });
    await repo.reviewPersonalizedEmailDraft(soleyId, draftId, "approved", null);
    const { contact } = await makeCompanyContact("HasDraftContact");
    await repo.addCampaignRecipients(campaignId, [contact.id]);
    const campaign = (await repo.getCampaign(campaignId))!;
    const result = await canLaunchCampaign(campaign);
    expect(result.ok).toBe(true);
  });

  it("canLaunchCampaign still blocks a campaign with zero steps and zero approved drafts", async () => {
    const campaignId = await makeNoStepCampaign("Zero-step, no draft");
    const campaign = (await repo.getCampaign(campaignId))!;
    const result = await canLaunchCampaign(campaign);
    expect(result.ok).toBe(false);
  });

  it("sends the approved draft's own subject/body with a real unsubscribe link substituted in", async () => {
    const campaignId = await makeNoStepCampaign("Sends draft");
    const { company, contact } = await makeCompanyContact("SendTest");
    const draftId = await repo.createPersonalizedEmailDraft({
      brandId: soleyId, companyId: company.id, contactId: contact.id, campaignId,
      subject: "Dealer terms for SendTest Co", body: "Hello — real personalized offer here.", basis: "test",
    });
    await repo.reviewPersonalizedEmailDraft(soleyId, draftId, "approved", null);
    const recipient = await makeRecipient(campaignId, contact.id);

    const result = await sendCampaignStep(recipient, (await repo.getCampaign(campaignId))!, {
      id: contact.id, email: contact.email, fullName: contact.fullName, title: contact.role,
      companyId: company.id, companyName: "SendTest Co", industry: null, country: null, website: null,
      emailStatus: "accept_all",
    });

    expect(result.ok).toBe(true);
    expect(sendMock).toHaveBeenCalledTimes(1);
    const sentArgs = sendMock.mock.calls[0]![0];
    expect(sentArgs.subject).toBe("Dealer terms for SendTest Co");
    expect(sentArgs.text).toContain("real personalized offer here");
    expect(sentArgs.text).not.toContain("{{unsubscribe_url}}"); // substituted, not left as a raw token
    expect(sentArgs.text).toMatch(/\/api\/email\/unsubscribe\?/); // a real unsubscribe link is present
  });

  it("ignores a draft that is pending (not yet approved) — never sends unreviewed content", async () => {
    const campaignId = await makeNoStepCampaign("Pending draft only");
    const { company, contact } = await makeCompanyContact("PendingOnly");
    await repo.createPersonalizedEmailDraft({
      brandId: soleyId, companyId: company.id, contactId: contact.id, campaignId,
      subject: "Unreviewed subject", body: "Unreviewed body.", basis: "test",
    }); // left pending, never approved
    const recipient = await makeRecipient(campaignId, contact.id);

    const result = await sendCampaignStep(recipient, (await repo.getCampaign(campaignId))!, {
      id: contact.id, email: contact.email, fullName: contact.fullName, title: contact.role,
      companyId: company.id, companyName: "PendingOnly Co", industry: null, country: null, website: null,
      emailStatus: "accept_all",
    });

    expect(result.ok).toBe(false);
    expect(result.skipped).toBe("no_step");
    expect(sendMock).not.toHaveBeenCalled();
  });
});
