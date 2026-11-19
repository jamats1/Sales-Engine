/**
 * Campaign auto-pause safety net (stage 7 of the Explee-parity goal -
 * "automatically favor what's working" was the one stage confirmed fully
 * missing in the earlier audit). User-approved design: "safety-net only"
 * - auto-pause ONLY when bounces+complaints pass 5% of emails sent, after
 * at least 30 sent so one unlucky bounce can't trigger it; never pause
 * just because another campaign is doing better; never auto-resume.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { encryptSecrets } from "@/server/email/crypto";
import {
  checkCampaignHealthAndAutoPause, MIN_SENT_FOR_HEALTH_CHECK, BOUNCE_COMPLAINT_THRESHOLD,
} from "@/server/email/optimize";
import type { EmailMailbox } from "@/server/email/types";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";
process.env.SESSION_SECRET ||= "test-secret-0123456789abcdef";

let fakeUserId = "";
let fakeBrandId = "";
vi.mock("@/server/auth/session", () => ({
  getSessionUser: async () => ({ id: fakeUserId, email: "admin@internal.example", name: "Admin" }),
  getActiveBrandId: async () => fakeBrandId,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

let repo: SqliteRepository;
let soleyId: string;
let mailbox: EmailMailbox;
let adminId: string;

async function makeContact(email: string, name: string) {
  const company = await repo.insertCompany({
    canonicalName: name.toLowerCase() + " co", displayName: name + " Co",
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

/** Simulates `n` successful real sends for a campaign: one real contact +
 *  recipient + outbound message + "sent" event each, so both the sent
 *  count and the recipient-to-email join the health check relies on are
 *  real, not synthetic shortcuts. */
async function simulateSends(campaignId: string, n: number, emailPrefix: string): Promise<string[]> {
  const emails: string[] = [];
  for (let i = 0; i < n; i++) {
    const email = `${emailPrefix}${i}@example.com`;
    emails.push(email);
    const contact = await makeContact(email, `${emailPrefix} ${i}`);
    await repo.addCampaignRecipients(campaignId, [contact.id]);
    const threadId = await repo.createThread({
      brandId: soleyId, mailboxId: mailbox.id, contactId: contact.id, companyId: null,
      campaignId, recipientId: null, subject: "Intro", status: "open",
      assignedTo: null, starred: false, needsAttention: false, isRead: true,
      lastMessageAt: new Date().toISOString(),
    });
    const { id: messageId } = await repo.createMessage({
      brandId: soleyId, mailboxId: mailbox.id, threadId, campaignId, recipientId: null,
      direction: "outbound", fromAddress: mailbox.emailAddress, toAddresses: [email],
      ccAddresses: [], bccAddresses: [], subject: "Intro", bodyText: "Hello",
      rfcMessageId: `<auto-pause-test-${campaignId}-${i}@example.com>`, inReplyTo: null, referencesIds: [],
      aiClassification: null, aiConfidence: null, aiSummary: null, aiRecommendedAction: null, classifiedAt: null,
    });
    await repo.addEvent({ brandId: soleyId, messageId, type: "sent", provider: "smtp", payload: {} });
  }
  return emails;
}

async function makeActiveCampaign(name: string): Promise<string> {
  const id = await repo.createCampaign({
    brandId: soleyId, name, description: null, targetMarket: null, country: null, industry: null,
    offering: "Widgets", status: "active", tone: "professional", aiEnabled: false, mailboxIds: [mailbox.id],
    dailyLimit: 100, timezone: "UTC", permittedDays: [0, 1, 2, 3, 4, 5, 6], windowStartHour: 0, windowEndHour: 23,
    scheduleAt: null, createdBy: null,
  });
  return id;
}

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  ({ soleyId } = await seedBrands(repo));
  const mailboxId = await repo.createMailbox({
    brandId: soleyId, name: "Test mailbox", emailAddress: "sales@soleyb2b.com", provider: "smtp",
    providerConfig: { smtp_host: "mail.example.com", smtp_port: 587, smtp_security: "starttls" },
    sendingStatus: "active", authStatus: "untested", health: "untested",
    dailyLimit: 500, hourlyLimit: 200, timezone: "UTC",
  });
  await repo.setMailboxSecrets(mailboxId, encryptSecrets({ smtp_password: "secret" }));
  mailbox = (await repo.getMailbox(mailboxId))!;
  adminId = await repo.createUser("admin@internal.example", "Admin", "admin-password-123");
  await repo.addMembership(adminId, soleyId, "admin");
  fakeUserId = adminId;
  fakeBrandId = soleyId;
});

afterAll(() => {
  setRepositoryForTesting(null);
  repo?.close();
});

describe("getCampaignHealthStats", () => {
  it("counts real sent events and real bounce/complaint suppressions for this campaign only", async () => {
    const campaignId = await makeActiveCampaign("Health stats check");
    const emails = await simulateSends(campaignId, 10, "healthstats");
    await repo.addSuppression({ brandId: soleyId, emailAddress: emails[0]!, reason: "hard_bounce", source: "test" });
    await repo.addSuppression({ brandId: soleyId, emailAddress: emails[1]!, reason: "complaint", source: "test" });
    // A suppression reason that doesn't count as damage (plain unsubscribe) must not be counted.
    await repo.addSuppression({ brandId: soleyId, emailAddress: emails[2]!, reason: "unsubscribe", source: "test" });

    const stats = await repo.getCampaignHealthStats(campaignId);
    expect(stats.sent).toBe(10);
    expect(stats.bouncedOrComplained).toBe(2);
  });
});

describe("checkCampaignHealthAndAutoPause (safety-net only)", () => {
  it("leaves a healthy campaign untouched", async () => {
    const campaignId = await makeActiveCampaign("Healthy campaign");
    await simulateSends(campaignId, 40, "healthy");
    // No suppressions added - 0% bounce rate.
    await checkCampaignHealthAndAutoPause();
    const after = await repo.getCampaign(campaignId);
    expect(after!.status).toBe("active");
    expect(after!.autoPausedAt).toBeNull();
  });

  it("does NOT pause an unhealthy campaign if volume is below the minimum (avoids noise from one unlucky bounce)", async () => {
    const campaignId = await makeActiveCampaign("Low volume, high rate");
    const emails = await simulateSends(campaignId, MIN_SENT_FOR_HEALTH_CHECK - 10, "lowvol");
    // 100% bounce rate, but well under MIN_SENT_FOR_HEALTH_CHECK.
    for (const e of emails) await repo.addSuppression({ brandId: soleyId, emailAddress: e, reason: "hard_bounce", source: "test" });

    await checkCampaignHealthAndAutoPause();
    const after = await repo.getCampaign(campaignId);
    expect(after!.status).toBe("active");
    expect(after!.autoPausedAt).toBeNull();
  });

  it("auto-pauses a real unhealthy campaign once it has enough volume, with a plain-language reason and an audit record", async () => {
    const campaignId = await makeActiveCampaign("Unhealthy campaign");
    const total = MIN_SENT_FOR_HEALTH_CHECK + 10; // comfortably over the minimum
    const emails = await simulateSends(campaignId, total, "unhealthy");
    const bounceCount = Math.ceil(total * (BOUNCE_COMPLAINT_THRESHOLD + 0.03)); // clearly over threshold
    for (let i = 0; i < bounceCount; i++) {
      await repo.addSuppression({ brandId: soleyId, emailAddress: emails[i]!, reason: i % 2 === 0 ? "hard_bounce" : "complaint", source: "test" });
    }

    const paused = await checkCampaignHealthAndAutoPause();
    expect(paused.some((p) => p.campaignId === campaignId)).toBe(true);

    const after = await repo.getCampaign(campaignId);
    expect(after!.status).toBe("paused");
    expect(after!.autoPausedAt).toBeTruthy();
    expect(after!.autoPauseReason).toContain("%");
    expect(after!.autoPauseReason).toContain(String(total));
  });

  it("never re-evaluates (and never re-pauses or un-pauses) a campaign that was already auto-paused", async () => {
    const campaignId = await makeActiveCampaign("Already auto-paused");
    await repo.updateCampaign(campaignId, {
      status: "paused", autoPausedAt: "2020-01-01T00:00:00.000Z", autoPauseReason: "stale reason",
    });
    // Even though this campaign's status isn't "active" (guard #1) AND it
    // already has autoPausedAt (guard #2), confirm the reason/timestamp
    // are never touched again by a later run.
    await checkCampaignHealthAndAutoPause();
    const after = await repo.getCampaign(campaignId);
    expect(after!.autoPausedAt).toBe("2020-01-01T00:00:00.000Z");
    expect(after!.autoPauseReason).toBe("stale reason");
  });

  it("never touches a campaign that isn't active (draft/completed/cancelled)", async () => {
    const campaignId = await makeActiveCampaign("Draft campaign");
    await repo.updateCampaign(campaignId, { status: "draft" });
    const emails = await simulateSends(campaignId, 50, "draftunhealthy");
    for (const e of emails) await repo.addSuppression({ brandId: soleyId, emailAddress: e, reason: "hard_bounce", source: "test" });

    await checkCampaignHealthAndAutoPause();
    const after = await repo.getCampaign(campaignId);
    expect(after!.status).toBe("draft"); // untouched - never flipped to paused
    expect(after!.autoPausedAt).toBeNull();
  });

  it("relaunching an auto-paused campaign (setCampaignStatusAction) clears the auto-pause record", async () => {
    const campaignId = await makeActiveCampaign("Relaunch me");
    await simulateSends(campaignId, 5, "relaunch"); // enough recipients for canLaunchCampaign's checks
    await repo.setSequenceSteps(campaignId, [{ stepIndex: 0, subject: "Hi {{first_name}}", body: "Body text long enough.", delayDays: 0 }]);
    await repo.updateCampaign(campaignId, {
      status: "paused", autoPausedAt: "2020-01-01T00:00:00.000Z", autoPauseReason: "was unhealthy",
    });

    const { setCampaignStatusAction } = await import("@/server/email-actions");
    const r = await setCampaignStatusAction(campaignId, "active");
    expect(r.error).toBeNull();

    const after = await repo.getCampaign(campaignId);
    expect(after!.status).toBe("active");
    expect(after!.autoPausedAt).toBeNull();
    expect(after!.autoPauseReason).toBeNull();
  });
});
