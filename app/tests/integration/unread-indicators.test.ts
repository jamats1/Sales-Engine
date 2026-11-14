/**
 * Unread/read indicators (Phase 4 item #4) — confirmed absent in the
 * original review ("unread/read indicators" listed under genuinely not
 * implemented).
 *
 * Covers, on in-memory SQLite, no real network I/O:
 *  1. A new inbound message from an unknown sender creates its thread
 *     already unread.
 *  2. Marking a thread read (what happens when a member actually opens
 *     it) clears the flag, and the unread count reflects it.
 *  3. A genuine reply (matched via In-Reply-To to our own outbound
 *     Message-ID - real threading, not just "same sender address") flips
 *     a previously-read thread back to unread.
 *  4. A bounce notification also marks its thread unread (it's new
 *     information the user hasn't seen, even though it's not a human
 *     reply and is never classified as one).
 *  5. A thread created purely by an outbound send (no reply yet) starts
 *     read - nothing to notify about until someone actually replies.
 *  6. The unread count is strictly brand-scoped.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { encryptSecrets } from "@/server/email/crypto";
import { ingestInbound } from "@/server/email/sync";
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
let huandaId: string;
let mailbox: EmailMailbox;
let rfcCounter = 0;
function nextRfc() {
  return `<unread-test-${++rfcCounter}@example.com>`;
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

async function makeContact(brandId: string, email: string, name: string) {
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
    profileUrl: null, email, emailStatus: "found",
    emailSourceId: null, verificationProvider: null, verifiedAt: null,
    influence: null, confidence: "medium", sourceId: src.id, reviewStatus: "approved",
  });
}

async function makeOutboundThread(brandId: string, mb: EmailMailbox, email: string, name: string) {
  const contact = await makeContact(brandId, email, name);
  const campaignId = await repo.createCampaign({
    brandId, name: `${name} campaign ${Math.random()}`, description: null, targetMarket: null,
    country: null, industry: null, offering: "Widgets", status: "active", tone: "professional",
    aiEnabled: false, mailboxIds: [mb.id], dailyLimit: 0, timezone: "UTC",
    permittedDays: [0, 1, 2, 3, 4, 5, 6], windowStartHour: 0, windowEndHour: 24, scheduleAt: null, createdBy: null,
  });
  await repo.setSequenceSteps(campaignId, [{ stepIndex: 0, subject: "Hi", body: "Body text here", delayDays: 0 }]);
  await repo.addCampaignRecipients(campaignId, [contact.id]);
  const recipient = (await repo.listCampaignRecipients(campaignId, {})).items[0]!;
  const campaign = (await repo.getCampaign(campaignId))!;
  const sendResult = await sendCampaignStep(recipient, campaign, {
    id: contact.id, email: contact.email, fullName: contact.fullName, title: null,
    companyName: `${name} Co`, industry: "Machinery", country: "KE", website: null,
  });
  if (!sendResult.ok) throw new Error(`send failed: ${JSON.stringify(sendResult)}`);
  const sentMsg = (await repo.getMessage((sendResult as any).messageId))!;
  return { contact, sentMsg };
}

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  ({ soleyId, huandaId } = await seedBrands(repo));
  mailbox = await makeMailbox(soleyId, "sales@soleyb2b.com");
});

afterAll(() => vi.restoreAllMocks());

describe("unread/read indicators (0017)", () => {
  it("a new inbound message from an unknown sender creates its thread unread", async () => {
    await ingestInbound(mailbox, {
      rfcMessageId: nextRfc(), fromAddress: "prospect1@example.com", toAddresses: [mailbox.emailAddress],
      subject: "Hello", bodyText: "Interested, send pricing", inReplyTo: null, references: [], date: new Date().toISOString(),
    });
    const threads = (await repo.listThreads(soleyId, { status: "open" })).items;
    const newest = threads.sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1))[0]!;
    expect(newest.isRead).toBe(false);
  });

  it("marking a thread read clears the flag and the unread count drops", async () => {
    const before = await repo.countUnreadThreads(soleyId);
    expect(before).toBeGreaterThan(0);
    const threads = (await repo.listThreads(soleyId, { status: "open" })).items;
    const unread = threads.find((t) => !t.isRead)!;
    await repo.updateThread(unread.id, { isRead: true });
    const after = await repo.countUnreadThreads(soleyId);
    expect(after).toBe(before - 1);
    expect((await repo.getThread(unread.id))!.isRead).toBe(true);
  });

  it("a genuine reply (matched by In-Reply-To) flips a read thread back to unread", async () => {
    const { sentMsg } = await makeOutboundThread(soleyId, mailbox, "replier@example.com", "Replier");
    expect((await repo.getThread(sentMsg.threadId))!.isRead).toBe(true); // outbound-only so far

    await ingestInbound(mailbox, {
      rfcMessageId: nextRfc(), fromAddress: "replier@example.com", toAddresses: [mailbox.emailAddress],
      subject: "Re: Hi", bodyText: "Yes, interested", inReplyTo: sentMsg.rfcMessageId, references: [], date: new Date().toISOString(),
    });
    expect((await repo.getThread(sentMsg.threadId))!.isRead).toBe(false);
  });

  it("a bounce notification marks its thread unread too", async () => {
    const { sentMsg } = await makeOutboundThread(soleyId, mailbox, "bounces@example.com", "BounceTarget");
    await repo.updateThread(sentMsg.threadId, { isRead: true });

    const bounceR = await ingestInbound(mailbox, {
      rfcMessageId: nextRfc(), fromAddress: "mailer-daemon@example.com", toAddresses: [mailbox.emailAddress],
      subject: "Undelivered Mail Returned to Sender", bodyText: "...",
      inReplyTo: sentMsg.rfcMessageId, references: [], date: new Date().toISOString(),
      dsn: { action: "failed", statusCode: "5.1.1", permanent: true, claimedRecipient: "bounces@example.com" },
    });
    expect(bounceR.ingested).toBe(true);
    expect((await repo.getThread(sentMsg.threadId))!.isRead).toBe(false);
  });

  it("a thread created purely by an outbound send starts read", async () => {
    const { sentMsg } = await makeOutboundThread(soleyId, mailbox, "outbound-target@example.com", "OutboundTarget");
    expect((await repo.getThread(sentMsg.threadId))!.isRead).toBe(true);
  });

  it("unread count is strictly brand-scoped", async () => {
    const soleyBefore = await repo.countUnreadThreads(soleyId);
    const huandaBefore = await repo.countUnreadThreads(huandaId);
    const huandaMailbox = await makeMailbox(huandaId, "sales@huanda.shop");
    await ingestInbound(huandaMailbox, {
      rfcMessageId: nextRfc(), fromAddress: "huanda-prospect@example.com", toAddresses: [huandaMailbox.emailAddress],
      subject: "Hi", bodyText: "Interested", inReplyTo: null, references: [], date: new Date().toISOString(),
    });
    expect(await repo.countUnreadThreads(huandaId)).toBe(huandaBefore + 1);
    expect(await repo.countUnreadThreads(soleyId)).toBe(soleyBefore); // unaffected
  });
});
