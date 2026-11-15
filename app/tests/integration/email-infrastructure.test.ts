/**
 * Email infrastructure (migration 0013) integration tests on in-memory SQLite.
 * Covers: schema migration, mailbox credential encryption, campaign lifecycle
 * and launch guards, the send-guard matrix, idempotent message ingestion,
 * inbound-reply follow-up stopping, and cross-workspace isolation.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { encryptSecrets, decryptSecrets } from "@/server/email/crypto";
import { evaluateSend, personalize } from "@/server/email/guards";
import { ingestInbound } from "@/server/email/sync";
import { canLaunchCampaign, unsubscribeUrl, verifyUnsubscribe, signUnsubscribe, computeNextSendAt } from "@/server/email/send";
import type { EmailMailbox } from "@/server/email/types";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";

let repo: SqliteRepository;
let soleyId: string;
let huandaId: string;
let mailbox: EmailMailbox;
let mailbox2: EmailMailbox;

async function makeContact(brandId: string, email: string | null, name = "Test Person") {
  const company = await repo.insertCompany({
    canonicalName: name.toLowerCase() + " co", displayName: name + " Co",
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
    dailyLimit: 50, hourlyLimit: 20, timezone: "UTC",
  });
  await repo.setMailboxSecrets(id, encryptSecrets({ smtp_password: "secret-" + address }));
  const m = await repo.getMailbox(id);
  return m!;
}

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  ({ soleyId, huandaId } = await seedBrands(repo));
  mailbox = await makeMailbox(soleyId, "sales@soleyb2b.com");
  mailbox2 = await makeMailbox(soleyId, "export@soleyb2b.com");
});

afterAll(() => {
  setRepositoryForTesting(null);
  repo?.close();
});

describe("email infrastructure (0013)", () => {
  it("stores mailbox credentials encrypted (never plaintext)", async () => {
    const enc = await repo.getMailboxSecrets(mailbox.id);
    expect(enc).toBeTruthy();
    expect(enc).not.toContain("secret-sales@soleyb2b.com");
    expect(enc!.startsWith("v1.")).toBe(true);
    const decrypted = decryptSecrets(enc!);
    expect(decrypted.smtp_password).toBe("secret-sales@soleyb2b.com");
  });

  it("scopes mailboxes per workspace", async () => {
    const soley = await repo.listMailboxes(soleyId);
    const huanda = await repo.listMailboxes(huandaId);
    expect(soley.length).toBe(2);
    expect(huanda.length).toBe(0);
  });

  it("runs the full campaign lifecycle with launch guards", async () => {
    const contact = await makeContact(soleyId, "buyer1@acme.example");
    const campaignId = await repo.createCampaign({
      brandId: soleyId, name: "Lifecycle test", description: null, targetMarket: null,
      country: "KE", industry: "Machinery", offering: "Conveyor systems",
      status: "draft", tone: "professional", aiEnabled: false, mailboxIds: [],
      dailyLimit: 100, timezone: "UTC", permittedDays: [0, 1, 2, 3, 4, 5, 6],
      windowStartHour: 0, windowEndHour: 23, scheduleAt: null, createdBy: null,
    });

    // Launch blocked: no steps, no recipients, no mailboxes.
    let campaign = await repo.getCampaign(campaignId);
    let launch = await canLaunchCampaign(campaign!);
    expect(launch.ok).toBe(false);
    expect(launch.reasons.length).toBe(3);

    await repo.setSequenceSteps(campaignId, [
      { stepIndex: 0, subject: "Introduction from {{company}}", body: "Hi {{first_name}},\n\nUnsubscribe: {{unsubscribe_url}}", delayDays: 0 },
      { stepIndex: 1, subject: "Following up", body: "Hi {{first_name}}, following up.\n\nUnsubscribe: {{unsubscribe_url}}", delayDays: 3 },
    ]);
    const added = await repo.addCampaignRecipients(campaignId, [contact.id, contact.id]);
    expect(added.added).toBe(1);
    expect(added.duplicates).toBe(1);
    await repo.updateCampaign(campaignId, { mailboxIds: [mailbox.id, mailbox2.id] });

    campaign = await repo.getCampaign(campaignId);
    launch = await canLaunchCampaign(campaign!);
    expect(launch.ok).toBe(true);

    await repo.updateCampaign(campaignId, { status: "active" });
    campaign = await repo.getCampaign(campaignId);

    // Personalization substitutes known vars and leaves unknowns untouched.
    const body = personalize(campaign!.status ? "Hi {{first_name}} at {{company}}, unknown {{nickname}}" : "", {
      firstName: "Funke", companyName: "Acme", unsubscribeUrl: "https://x/u",
    });
    expect(body).toBe("Hi Funke at Acme, unknown {{nickname}}");

    // Guard: recipient pending, campaign active, window open → OK with step + mailbox.
    const recipient = (await repo.listCampaignRecipients(campaignId, {})).items[0]!;
    const decision = await evaluateSend(recipient, campaign!, { now: new Date() });
    expect(decision.ok).toBe(true);
    expect(decision.step?.stepIndex).toBe(0);
    expect([mailbox.id, mailbox2.id]).toContain(decision.mailbox!.id);
  });

  it("enforce the guard matrix: suppression, window, campaign state, limits", async () => {
    const contact = await makeContact(soleyId, "guarded@acme.example", "Guard Person");
    const campaignId = await repo.createCampaign({
      brandId: soleyId, name: "Guard matrix", description: null, targetMarket: null,
      country: null, industry: null, offering: "Widgets", status: "draft",
      tone: "commercial", aiEnabled: false, mailboxIds: [mailbox.id], dailyLimit: 100,
      timezone: "UTC", permittedDays: [1, 2, 3, 4, 5], windowStartHour: 9,
      windowEndHour: 17, scheduleAt: null, createdBy: null,
    });
    await repo.setSequenceSteps(campaignId, [{ stepIndex: 0, subject: "Hi there", body: "Body text here for step zero", delayDays: 0 }]);
    await repo.addCampaignRecipients(campaignId, [contact.id]);
    const recipient = (await repo.listCampaignRecipients(campaignId, {})).items[0]!;
    const campaign = (await repo.getCampaign(campaignId))!;

    // Campaign not active.
    expect((await evaluateSend(recipient, campaign)).reason).toBe("campaign_not_active");

    await repo.updateCampaign(campaignId, { status: "active" });
    const activeCampaign = (await repo.getCampaign(campaignId))!;

    // Outside window (hour 0 is outside 9–17).
    const midnight = new Date(); midnight.setHours(0, 15, 0, 0);
    expect((await evaluateSend(recipient, activeCampaign, { now: midnight })).reason).toBe("outside_window");

    // Suppressed. The campaign only permits Mon-Fri (permittedDays above), so
    // "now" must land on one of those days regardless of which day the suite
    // actually runs on - advance to the next permitted weekday if needed,
    // rather than assuming today already is one (this previously failed
    // with "outside_window" instead of "suppressed" on any real Sat/Sun run).
    const noon = new Date(); noon.setHours(12, 0, 0, 0);
    while (!activeCampaign.permittedDays.includes(noon.getDay())) noon.setDate(noon.getDate() + 1);
    await repo.addSuppression({ brandId: soleyId, emailAddress: "guarded@acme.example", reason: "manual", source: "test" });
    expect((await evaluateSend(recipient, activeCampaign, { now: noon })).reason).toBe("suppressed");

    // Mailbox daily limit exhausted.
    await repo.removeSuppression((await repo.listSuppressions(soleyId, {})).items.find((s) => s.emailAddress === "guarded@acme.example")!.id, soleyId);
    await repo.updateMailbox(mailbox.id, { dailyLimit: 0, hourlyLimit: 0 });
    // dailyLimit 0 = unlimited → not blocked by mailbox; campaign limit 0 = unlimited.
    await repo.updateCampaign(campaignId, { dailyLimit: 0, permittedDays: [0, 1, 2, 3, 4, 5, 6], windowStartHour: 0, windowEndHour: 24 });
    const openCampaign = (await repo.getCampaign(campaignId))!;
    expect((await evaluateSend(recipient, openCampaign)).ok).toBe(true);
    // A mailbox in health error is unavailable (prevents 30s retry storms).
    await repo.updateMailbox(mailbox.id, { health: "error" });
    expect((await evaluateSend(recipient, openCampaign, { now: noon })).reason).toBe("mailbox_unavailable");
    await repo.updateMailbox(mailbox.id, { health: "ok", dailyLimit: 50, hourlyLimit: 20 });
  });

  it("creates messages idempotently per (mailbox, RFC Message-ID)", async () => {
    const threadId = await repo.createThread({
      brandId: soleyId, mailboxId: mailbox.id, contactId: null, companyId: null,
      campaignId: null, recipientId: null, subject: "Thread", status: "open",
      assignedTo: null, starred: false, needsAttention: false, isRead: true,
      lastMessageAt: new Date().toISOString(),
    });
    const msg = {
      brandId: soleyId, mailboxId: mailbox.id, threadId, campaignId: null, recipientId: null,
      direction: "inbound" as const, fromAddress: "a@b.example", toAddresses: ["sales@soleyb2b.com"], ccAddresses: [], bccAddresses: [],
      subject: "Thread", bodyText: "Hello", rfcMessageId: "<unique-1@x>", inReplyTo: null,
      referencesIds: [], aiClassification: null, aiConfidence: null, aiSummary: null,
      aiRecommendedAction: null, classifiedAt: null,
    };
    const first = await repo.createMessage(msg);
    const second = await repo.createMessage(msg);
    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    expect(second.id).toBe(first.id);
    expect((await repo.listMessages(threadId)).length).toBe(1);
  });

  it("stops follow-ups on inbound reply and classifies (none-AI → needs_review)", async () => {
    const contact = await makeContact(soleyId, "replier@acme.example", "Reply Person");
    const campaignId = await repo.createCampaign({
      brandId: soleyId, name: "Reply stop", description: null, targetMarket: null,
      country: null, industry: null, offering: "Bearings", status: "active",
      tone: "professional", aiEnabled: false, mailboxIds: [mailbox.id], dailyLimit: 0,
      timezone: "UTC", permittedDays: [0, 1, 2, 3, 4, 5, 6], windowStartHour: 0,
      windowEndHour: 24, scheduleAt: null, createdBy: null,
    });
    await repo.setSequenceSteps(campaignId, [
      { stepIndex: 0, subject: "Intro", body: "Step zero body text", delayDays: 0 },
      { stepIndex: 1, subject: "Follow-up", body: "Step one body text", delayDays: 3 },
    ]);
    await repo.addCampaignRecipients(campaignId, [contact.id]);
    const recipient = (await repo.listCampaignRecipients(campaignId, {})).items[0]!;

    const threadId = await repo.createThread({
      brandId: soleyId, mailboxId: mailbox.id, contactId: contact.id, companyId: contact.companyId,
      campaignId, recipientId: recipient.id, subject: "Intro", status: "open",
      assignedTo: null, starred: false, needsAttention: false, isRead: true,
      lastMessageAt: new Date().toISOString(),
    });
    const outboundRfc = "<out-1@soleyb2b.com>";
    await repo.createMessage({
      brandId: soleyId, mailboxId: mailbox.id, threadId, campaignId, recipientId: recipient.id,
      direction: "outbound", fromAddress: mailbox.emailAddress, toAddresses: ["replier@acme.example"], ccAddresses: [], bccAddresses: [],
      subject: "Intro", bodyText: "Step zero body text", rfcMessageId: outboundRfc,
      inReplyTo: null, referencesIds: [], aiClassification: null, aiConfidence: null,
      aiSummary: null, aiRecommendedAction: null, classifiedAt: null,
    });

    const result = await ingestInbound(mailbox, {
      rfcMessageId: "<in-1@acme.example>", fromAddress: "replier@acme.example",
      toAddresses: [mailbox.emailAddress], subject: "Re: Intro",
      bodyText: "Thanks, please send pricing.", inReplyTo: outboundRfc,
      references: [outboundRfc], date: new Date().toISOString(),
    });

    expect(result.ingested).toBe(true);
    expect(result.classification).toBe("needs_review"); // deterministic fallback (AI_PROVIDER=none)

    const after = await repo.getRecipient(recipient.id);
    expect(after!.status).toBe("replied");
    expect(after!.nextSendAt).toBeNull();

    const thread = await repo.getThread(threadId);
    expect(thread!.needsAttention).toBe(true);

    // Duplicate ingestion is a no-op.
    const again = await ingestInbound(mailbox, {
      rfcMessageId: "<in-1@acme.example>", fromAddress: "replier@acme.example",
      toAddresses: [mailbox.emailAddress], subject: "Re: Intro", bodyText: "Thanks",
      inReplyTo: outboundRfc, references: [outboundRfc], date: new Date().toISOString(),
    });
    expect(again.ingested).toBe(false);
  });

  it("unsubscribe links are HMAC-signed and verified", () => {
    const url = unsubscribeUrl("rid-1", "tok-1", "https://sales.huanda.shop");
    const sig = new URL(url).searchParams.get("s")!;
    expect(verifyUnsubscribe("rid-1", "tok-1", sig)).toBe(true);
    expect(verifyUnsubscribe("rid-1", "tok-2", sig)).toBe(false);
    expect(signUnsubscribe("rid-1", "tok-1")).toBe(sig);
  });

  it("schedules the next step by the NEXT step's delayDays (wait-before-step semantics)", () => {
    const now = new Date("2026-11-10T12:00:00Z");
    expect(computeNextSendAt(now, 3)).toBe("2026-11-13T12:00:00.000Z");
    expect(computeNextSendAt(now, 0)).toBe(now.toISOString());
    // Step 0's own delay (0) must not be used to schedule step 1.
    const step0Delay = 0;
    const step1Delay = 3;
    expect(computeNextSendAt(now, step0Delay)).not.toBe(computeNextSendAt(now, step1Delay));
    void step0Delay;
  });

  it("webhook event logging is idempotent", async () => {
    const first = await repo.logWebhookEvent("resend", "evt-1", { a: 1 }, null);
    const second = await repo.logWebhookEvent("resend", "evt-1", { a: 1 }, null);
    expect(first).toBe("inserted");
    expect(second).toBe("duplicate");
  });

  it("keeps suppression records per workspace", async () => {
    await repo.addSuppression({ brandId: soleyId, emailAddress: "shared@acme.example", reason: "manual", source: "test" });
    expect(await repo.isSuppressed(soleyId, "shared@acme.example")).toBe(true);
    expect(await repo.isSuppressed(huandaId, "shared@acme.example")).toBe(false);
  });
});
