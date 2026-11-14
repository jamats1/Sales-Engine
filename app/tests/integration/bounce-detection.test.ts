/**
 * IMAP bounce (RFC 3464 delivery-status-notification) detection — Phase 2E.
 *
 * Every fixture here is a REAL raw MIME source string, run through the
 * actual parseMimeEmail() (mailparser) and parseDeliveryStatus() — not a
 * pre-flattened mock object — then fed into the real ingestInbound(). Only
 * the IMAP connection itself is out of scope (receiveSince isn't called);
 * everything downstream of "here is a raw message" is the real pipeline.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { encryptSecrets } from "@/server/email/crypto";
import { parseMimeEmail } from "@/server/email/mime-parser";
import { parseDeliveryStatus } from "@/server/email/bounce";
import { ingestInbound } from "@/server/email/sync";
import type { EmailMailbox } from "@/server/email/types";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";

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
    profileUrl: null, email, emailStatus: "found", emailSourceId: null,
    verificationProvider: null, verifiedAt: null, influence: null, confidence: "medium",
    sourceId: src.id, reviewStatus: "approved",
  });
}

async function makeOpenCampaign(brandId: string, name: string, mailboxId: string) {
  const id = await repo.createCampaign({
    brandId, name, description: null, targetMarket: null, country: null, industry: null,
    offering: "x", status: "active", tone: "professional", aiEnabled: false, mailboxIds: [mailboxId],
    dailyLimit: 0, timezone: "UTC", permittedDays: [0, 1, 2, 3, 4, 5, 6], windowStartHour: 0, windowEndHour: 24,
    scheduleAt: null, createdBy: null,
  });
  await repo.setSequenceSteps(id, [{ stepIndex: 0, subject: "Intro", body: "Body", delayDays: 0 }]);
  return id;
}

/** Normalizes a raw MIME source through the REAL parser, into the same
 * shape adapters.ts's receiveSince() would produce — the only thing not
 * exercised here is the IMAP fetch itself. */
async function normalize(rawSource: string) {
  const parsed = await parseMimeEmail(rawSource);
  // Mirrors adapters.ts's receiveSince() exactly: the envelope-level
  // assertion alone (isDeliveryStatusNotification) routes to the bounce
  // path, even when the specific Action/Status fields didn't parse.
  const dsn = parsed.isDeliveryStatusNotification
    ? (parsed.deliveryStatusText ? parseDeliveryStatus(parsed.deliveryStatusText) : { action: null, statusCode: null, permanent: null, claimedRecipient: null })
    : null;
  return {
    rfcMessageId: parsed.messageId,
    fromAddress: parsed.fromAddress,
    toAddresses: parsed.toAddresses,
    subject: parsed.subject,
    bodyText: parsed.bodyText,
    inReplyTo: parsed.inReplyTo,
    references: parsed.references,
    date: parsed.date,
    dsn,
  };
}

function dsnFixture(opts: {
  rfcId: string; inReplyTo: string | null; action: string; status: string;
  finalRecipient: string; malformedStatusPart?: boolean;
}): string {
  const refHeaders = opts.inReplyTo
    ? `In-Reply-To: ${opts.inReplyTo}\r\nReferences: ${opts.inReplyTo}\r\n`
    : "";
  const statusPart = opts.malformedStatusPart
    ? "this is not a valid delivery-status block at all, just garbage\r\n"
    : [
        "Reporting-MTA: dns; mail.soleyb2b.com",
        "Arrival-Date: Thu, 12 Nov 2026 11:59:00 +0000",
        "",
        `Final-Recipient: rfc822; ${opts.finalRecipient}`,
        `Original-Recipient: rfc822; ${opts.finalRecipient}`,
        `Action: ${opts.action}`,
        `Status: ${opts.status}`,
        "Remote-MTA: dns; invalid-domain.example",
        `Diagnostic-Code: smtp; ${opts.status === "5.1.1" ? "550" : "450"} ${opts.status} <${opts.finalRecipient}>: delivery failed`,
      ].join("\r\n") + "\r\n";

  return [
    "From: Mail Delivery System <mailer-daemon@mail.soleyb2b.com>",
    "To: sales@soleyb2b.com",
    "Subject: Undelivered Mail Returned to Sender",
    `Message-ID: ${opts.rfcId}`,
    "Date: Thu, 12 Nov 2026 12:00:00 +0000",
    ...(refHeaders ? [refHeaders.trimEnd()] : []),
    "MIME-Version: 1.0",
    'Content-Type: multipart/report; report-type=delivery-status; boundary="BOUNDARY1"',
    "",
    "--BOUNDARY1",
    "Content-Type: text/plain; charset=us-ascii",
    "",
    "This is the mail system at host mail.soleyb2b.com.",
    "",
    "I'm sorry to have to inform you that your message could not",
    "be delivered to one or more recipients. It's attached below.",
    "",
    `<${opts.finalRecipient}>: host invalid-domain.example said: 550 5.1.1 Recipient address rejected`,
    "",
    "--BOUNDARY1",
    "Content-Type: message/delivery-status",
    "",
    statusPart,
    "--BOUNDARY1--",
    "",
  ].join("\r\n");
}

function humanReplyFixture(opts: { rfcId: string; inReplyTo: string; from: string }): string {
  return [
    `From: ${opts.from}`,
    "To: sales@soleyb2b.com",
    "Subject: Re: Intro",
    `Message-ID: ${opts.rfcId}`,
    "Date: Thu, 12 Nov 2026 12:00:00 +0000",
    `In-Reply-To: ${opts.inReplyTo}`,
    `References: ${opts.inReplyTo}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=us-ascii",
    "",
    "Thanks for reaching out, please send pricing.",
    "",
  ].join("\r\n");
}

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  ({ soleyId } = await seedBrands(repo));
  mailbox = await makeMailbox(soleyId, "sales@soleyb2b.com");
});

afterAll(() => {
  setRepositoryForTesting(null);
  repo?.close();
});

async function makeOutboundMessage(opts: { rfcId: string; to: string; recipientId?: string | null; campaignId?: string | null }) {
  const threadId = await repo.createThread({
    brandId: soleyId, mailboxId: mailbox.id, contactId: null, companyId: null,
    campaignId: opts.campaignId ?? null, recipientId: opts.recipientId ?? null, subject: "Intro", status: "open",
    assignedTo: null, starred: false, needsAttention: false, isRead: true, lastMessageAt: new Date().toISOString(),
  });
  await repo.createMessage({
    brandId: soleyId, mailboxId: mailbox.id, threadId, campaignId: opts.campaignId ?? null, recipientId: opts.recipientId ?? null,
    direction: "outbound", fromAddress: mailbox.emailAddress, toAddresses: [opts.to], ccAddresses: [], bccAddresses: [],
    subject: "Intro", bodyText: "Step zero body text", rfcMessageId: opts.rfcId,
    inReplyTo: null, referencesIds: [], aiClassification: null, aiConfidence: null,
    aiSummary: null, aiRecommendedAction: null, classifiedAt: null,
  });
  return threadId;
}

/** Builds a fully-wired recipient (contact + active campaign + sequence +
 * one real outbound message), ready for a bounce fixture to reference. */
async function makeSentRecipient(email: string, name: string, outRfc: string) {
  const contact = await makeContact(soleyId, email, name);
  const campaignId = await makeOpenCampaign(soleyId, name + " campaign", mailbox.id);
  await repo.addCampaignRecipients(campaignId, [contact.id]);
  const recipient = (await repo.listCampaignRecipients(campaignId, {})).items[0]!;
  await makeOutboundMessage({ rfcId: outRfc, to: email, recipientId: recipient.id, campaignId });
  return recipient;
}

describe("1. Recognizing structured DSNs from representative fixtures", () => {
  it("a well-formed permanent-failure DSN is recognized via its message/delivery-status part (not subject/body guessing)", async () => {
    const raw = dsnFixture({ rfcId: "<b1@mail.soleyb2b.com>", inReplyTo: null, action: "failed", status: "5.1.1", finalRecipient: "x@invalid.example" });
    const n = await normalize(raw);
    expect(n.dsn?.action).toBe("failed");
    expect(n.dsn?.statusCode).toBe("5.1.1");
    expect(n.dsn?.permanent).toBe(true);
    expect(n.dsn?.claimedRecipient).toBe("x@invalid.example");
  });

  it("an ordinary human reply has no DSN part at all", async () => {
    const raw = humanReplyFixture({ rfcId: "<r1@acme.example>", inReplyTo: "<out@soleyb2b.com>", from: "person@acme.example" });
    const n = await normalize(raw);
    expect(n.dsn).toBeNull();
  });
});

describe("2. Bounces never count as replies or trigger reply-triggered workflows", () => {
  it("a matched permanent bounce: no 'replied' event, no AI reply classification, recipient does NOT end up status 'replied'", async () => {
    const recipient = await makeSentRecipient("case2@invalid-domain.example", "Case2", "<case2-out@soleyb2b.com>");
    const before = await repo.countEvents(soleyId, "replied");

    const raw = dsnFixture({ rfcId: "<case2-bounce@mail.soleyb2b.com>", inReplyTo: "<case2-out@soleyb2b.com>", action: "failed", status: "5.1.1", finalRecipient: "case2@invalid-domain.example" });
    const result = await ingestInbound(mailbox, await normalize(raw));

    expect(result.ingested).toBe(true);
    expect(result.classification).toBe("automated_response"); // never a human-reply classification
    expect(await repo.countEvents(soleyId, "replied")).toBe(before); // unchanged — not counted as a reply
    const after = await repo.getRecipient(recipient.id);
    expect(after!.status).not.toBe("replied");
    expect(after!.status).toBe("bounced");
  });
});

describe("3. Permanent vs. temporary distinction", () => {
  it("a permanent (5.x.x) failure suppresses the trusted address and stops the recipient", async () => {
    const recipient = await makeSentRecipient("permanent@invalid-domain.example", "Permanent", "<permanent-out@soleyb2b.com>");
    const raw = dsnFixture({ rfcId: "<permanent-bounce@mail.soleyb2b.com>", inReplyTo: "<permanent-out@soleyb2b.com>", action: "failed", status: "5.1.1", finalRecipient: "permanent@invalid-domain.example" });
    const result = await ingestInbound(mailbox, await normalize(raw));

    expect(result.bounce).toEqual({ permanent: true, matched: true });
    expect(await repo.isSuppressed(soleyId, "permanent@invalid-domain.example")).toBe(true);
    expect((await repo.getRecipient(recipient.id))!.status).toBe("bounced");
    expect((await repo.getRecipient(recipient.id))!.nextSendAt).toBeNull();
  });

  it("a temporary (4.x.x) failure does NOT suppress and does NOT stop the recipient — the sequence may still succeed on retry — and is never counted as a reply either", async () => {
    const recipient = await makeSentRecipient("temporary@slow-domain.example", "Temporary", "<temporary-out@soleyb2b.com>");
    const repliedBefore = await repo.countEvents(soleyId, "replied");
    const raw = dsnFixture({ rfcId: "<temporary-bounce@mail.soleyb2b.com>", inReplyTo: "<temporary-out@soleyb2b.com>", action: "delayed", status: "4.2.2", finalRecipient: "temporary@slow-domain.example" });
    const result = await ingestInbound(mailbox, await normalize(raw));

    expect(result.bounce).toEqual({ permanent: false, matched: true });
    expect(result.classification).toBe("automated_response"); // never the human-reply classifier
    expect(await repo.isSuppressed(soleyId, "temporary@slow-domain.example")).toBe(false); // PERMANENT suppression test
    expect(await repo.countEvents(soleyId, "replied")).toBe(repliedBefore); // not counted as a reply
    const after = await repo.getRecipient(recipient.id);
    expect(after!.status).toBe("pending"); // untouched — the sequence can still proceed
  });
});

describe("4. Matching a bounce to an outbound message and brand before suppressing — never from the body alone", () => {
  it("a permanent DSN that does NOT reference any of our outbound messages suppresses NOTHING, even though its body names an address, and still does not count as a reply", async () => {
    const repliedBefore = await repo.countEvents(soleyId, "replied");
    const raw = dsnFixture({ rfcId: "<unlinked-bounce@mail.soleyb2b.com>", inReplyTo: null, action: "failed", status: "5.1.1", finalRecipient: "unlinked-target@invalid.example" });
    const result = await ingestInbound(mailbox, await normalize(raw));

    expect(result.ingested).toBe(true);
    expect(result.bounce).toEqual({ permanent: true, matched: false });
    // The body/DSN explicitly names this address, but with no match to a
    // real outbound message, nothing is trusted enough to suppress.
    expect(await repo.isSuppressed(soleyId, "unlinked-target@invalid.example")).toBe(false);
    expect(result.classification).toBe("automated_response"); // never the human-reply classifier
    expect(await repo.countEvents(soleyId, "replied")).toBe(repliedBefore); // not counted as a reply
  });

  it("matching requires the correct mailbox (and therefore brand), not just a coincidentally-identical Message-ID", async () => {
    // Two different mailboxes each send a message that happens to share
    // the exact same RFC Message-ID (e.g. two systems with a predictable
    // ID scheme). A bounce arriving at mailbox A must only ever match A's
    // own record — getMessageByRfc is scoped by mailbox_id in the schema,
    // confirming that holds via the real ingestion path, not just reading
    // the SQL.
    const otherMailbox = await makeMailbox(soleyId, "other@soleyb2b.com");
    const sharedRfc = "<shared-id@coincidence.example>";
    await makeOutboundMessage({ rfcId: sharedRfc, to: "mailbox-a-real-recipient@acme.example" });
    // A different outbound message, different mailbox, same RFC id.
    await repo.createMessage({
      brandId: soleyId, mailboxId: otherMailbox.id,
      threadId: await repo.createThread({
        brandId: soleyId, mailboxId: otherMailbox.id, contactId: null, companyId: null,
        campaignId: null, recipientId: null, subject: "Intro", status: "open",
        assignedTo: null, starred: false, needsAttention: false, isRead: true, lastMessageAt: new Date().toISOString(),
      }),
      campaignId: null, recipientId: null, direction: "outbound", fromAddress: otherMailbox.emailAddress,
      toAddresses: ["mailbox-b-different-recipient@acme.example"], ccAddresses: [], bccAddresses: [], subject: "Intro", bodyText: "x",
      rfcMessageId: sharedRfc, inReplyTo: null, referencesIds: [], aiClassification: null,
      aiConfidence: null, aiSummary: null, aiRecommendedAction: null, classifiedAt: null,
    });

    // Bounce arrives at the FIRST mailbox, referencing the shared RFC id.
    const raw = dsnFixture({ rfcId: "<shared-id-bounce@mail.soleyb2b.com>", inReplyTo: sharedRfc, action: "failed", status: "5.1.1", finalRecipient: "mailbox-a-real-recipient@acme.example" });
    await ingestInbound(mailbox, await normalize(raw));

    // Must suppress mailbox A's real recipient, never mailbox B's —
    // proving the match used mailbox.id, not the Message-ID alone.
    expect(await repo.isSuppressed(soleyId, "mailbox-a-real-recipient@acme.example")).toBe(true);
    expect(await repo.isSuppressed(soleyId, "mailbox-b-different-recipient@acme.example")).toBe(false);
  });

  it("suppression uses OUR recorded recipient address, not whatever the DSN claims, when they'd disagree", async () => {
    // A hostile/misconfigured relay could rewrite Final-Recipient to a
    // different address than the one we actually sent to. The fix must
    // suppress what WE sent to, never the DSN's own claim.
    await makeSentRecipient("real-recipient@acme.example", "Trust", "<trust-out@soleyb2b.com>");

    const raw = dsnFixture({ rfcId: "<trust-bounce@mail.soleyb2b.com>", inReplyTo: "<trust-out@soleyb2b.com>", action: "failed", status: "5.1.1", finalRecipient: "attacker-claimed@elsewhere.example" });
    const n = await normalize(raw);
    expect(n.dsn?.claimedRecipient).toBe("attacker-claimed@elsewhere.example"); // confirms the claim really differs
    await ingestInbound(mailbox, n);

    expect(await repo.isSuppressed(soleyId, "real-recipient@acme.example")).toBe(true); // what we actually sent to
    expect(await repo.isSuppressed(soleyId, "attacker-claimed@elsewhere.example")).toBe(false); // never trusted
  });

  it("brand isolation: a bounce on a Soley mailbox never suppresses in another brand", async () => {
    const { huandaId } = await seedBrands(repo);
    await makeOutboundMessage({ rfcId: "<brand-out@soleyb2b.com>", to: "brandcheck@invalid.example" });
    const raw = dsnFixture({ rfcId: "<brand-bounce@mail.soleyb2b.com>", inReplyTo: "<brand-out@soleyb2b.com>", action: "failed", status: "5.1.1", finalRecipient: "brandcheck@invalid.example" });
    await ingestInbound(mailbox, await normalize(raw));

    expect(await repo.isSuppressed(soleyId, "brandcheck@invalid.example")).toBe(true);
    expect(await repo.isSuppressed(huandaId, "brandcheck@invalid.example")).toBe(false);
  });
});

describe("5. Duplicates, malformed notifications, and ordinary human replies", () => {
  it("the same bounce notification ingested twice is a safe no-op the second time", async () => {
    const raw = dsnFixture({ rfcId: "<dup-bounce@mail.soleyb2b.com>", inReplyTo: null, action: "failed", status: "5.1.1", finalRecipient: "dup@invalid.example" });
    const n = await normalize(raw);
    const first = await ingestInbound(mailbox, n);
    const second = await ingestInbound(mailbox, n);
    expect(first.ingested).toBe(true);
    expect(second.ingested).toBe(false);
  });

  it("a malformed delivery-status part (claims the MIME type but unparsable content) never crashes, never guesses a suppression, and is NOT counted as a human reply", async () => {
    const repliedBefore = await repo.countEvents(soleyId, "replied");
    const raw = dsnFixture({
      rfcId: "<malformed@mail.soleyb2b.com>", inReplyTo: null, action: "failed", status: "5.1.1",
      finalRecipient: "irrelevant@invalid.example", malformedStatusPart: true,
    });
    const n = await normalize(raw);
    // The envelope itself still asserts "multipart/report;report-type=
    // delivery-status" — that structural fact alone is enough to withhold
    // reply-counting, even though the specific Action: field inside this
    // particular part never parsed.
    expect(n.dsn).not.toBeNull();
    expect(n.dsn?.action).toBeNull();
    const result = await ingestInbound(mailbox, n);
    expect(result.ingested).toBe(true); // doesn't throw, doesn't drop the message
    expect(await repo.isSuppressed(soleyId, "irrelevant@invalid.example")).toBe(false); // never guesses
    expect(result.classification).toBe("automated_response"); // never the human-reply classifier
    expect(await repo.countEvents(soleyId, "replied")).toBe(repliedBefore); // not counted as a reply
  });

  it("an ordinary human reply is completely unaffected — still counts as a reply, still stops the sequence", async () => {
    const recipient = await makeSentRecipient("human@acme.example", "Human", "<human-out@soleyb2b.com>");

    const raw = humanReplyFixture({ rfcId: "<human-reply@acme.example>", inReplyTo: "<human-out@soleyb2b.com>", from: "human@acme.example" });
    const n = await normalize(raw);
    expect(n.dsn).toBeNull();
    const result = await ingestInbound(mailbox, n);

    expect(result.ingested).toBe(true);
    expect(result.classification).not.toBe("automated_response"); // real classifier ran, not the bounce shortcut
    expect(await repo.countEvents(soleyId, "replied")).toBeGreaterThan(0);
    expect((await repo.getRecipient(recipient.id))!.status).toBe("replied");
  });
});
