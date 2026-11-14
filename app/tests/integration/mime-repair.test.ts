/**
 * Regression coverage for the repair failure (Phase 7 postmortem): an
 * earlier ad-hoc repair pass fed mailparser a truncated copy of a raw
 * message and saved the result after checking only a short preview of it,
 * producing thousands of replacement characters further into the text.
 *
 * This asserts the two guarantees that failure violated:
 *  1. Incomplete (truncated) raw source is REJECTED, never reprocessed.
 *  2. The pre-repair value is preserved (audit_events) before any
 *     overwrite, and a repair is a no-op if the output still looks
 *     corrupted or isn't actually different from what's already stored.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { looksLikeCompleteMimeSource, repairMessageFromRawSource } from "@/server/email/repair";
import type { EmailMailbox } from "@/server/email/types";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";

let repo: SqliteRepository;
let soleyId: string;
let mailbox: EmailMailbox;

const BOUNDARY = "----=_Part_test_12345";
const COMPLETE_SOURCE =
  `Content-Type: multipart/alternative; boundary="${BOUNDARY}"\r\n\r\n` +
  `--${BOUNDARY}\r\n` +
  `Content-Type: text/plain;charset=UTF-8\r\n` +
  `Content-Transfer-Encoding: base64\r\n\r\n` +
  Buffer.from("Hello Tabani,\n\nThanks for the enquiry.\n\nBest,\nSupplier", "utf8").toString("base64") +
  `\r\n--${BOUNDARY}--\r\n`;

// Same content, but cut off before the closing boundary — exactly the
// shape of the original bug (IMAP fetch truncated mid-structure).
const TRUNCATED_SOURCE = COMPLETE_SOURCE.slice(0, COMPLETE_SOURCE.indexOf("--" + BOUNDARY + "--") - 5);

async function makeThreadAndMessage(storedBodyText: string) {
  const threadId = await repo.createThread({
    brandId: soleyId, mailboxId: mailbox.id, contactId: null, companyId: null,
    campaignId: null, recipientId: null, subject: "Repair test", status: "open",
    assignedTo: null, starred: false, needsAttention: false, isRead: true,
    lastMessageAt: new Date().toISOString(),
  });
  const { id } = await repo.createMessage({
    brandId: soleyId, mailboxId: mailbox.id, threadId, campaignId: null, recipientId: null,
    direction: "inbound", fromAddress: "buyer@example.com", toAddresses: [mailbox.emailAddress], ccAddresses: [], bccAddresses: [],
    subject: "Repair test", bodyText: storedBodyText, rfcMessageId: `<${Math.random()}@example.com>`,
    inReplyTo: null, referencesIds: [], aiClassification: null, aiConfidence: null,
    aiSummary: null, aiRecommendedAction: null, classifiedAt: null,
  });
  return id;
}

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  ({ soleyId } = await seedBrands(repo));
  const mailboxId = await repo.createMailbox({
    brandId: soleyId, name: "Test mailbox", emailAddress: "jama@soleyb2b.com", provider: "smtp",
    providerConfig: { smtp_host: "mail.example.com", smtp_port: 587, smtp_security: "starttls" },
    sendingStatus: "active", authStatus: "untested", health: "untested",
    dailyLimit: 50, hourlyLimit: 20, timezone: "UTC",
  });
  mailbox = (await repo.getMailbox(mailboxId))!;
});

describe("looksLikeCompleteMimeSource", () => {
  it("accepts a multipart message whose closing boundary is present", () => {
    expect(looksLikeCompleteMimeSource(COMPLETE_SOURCE)).toBe(true);
  });

  it("rejects a multipart message cut off before its closing boundary", () => {
    expect(looksLikeCompleteMimeSource(TRUNCATED_SOURCE)).toBe(false);
  });

  it("accepts plain single-part messages (nothing to truncate mid-structure)", () => {
    expect(looksLikeCompleteMimeSource("Subject: hi\r\n\r\nJust plain text, no boundary at all.")).toBe(true);
  });
});

describe("repairMessageFromRawSource", () => {
  it("refuses to reprocess incomplete source, and makes no changes at all", async () => {
    const id = await makeThreadAndMessage("------=_Part_old_garbled\r\nContent-Type: text/plain\r\n\r\ngarbled");
    const before = await repo.getMessage(id);

    const result = await repairMessageFromRawSource(id, TRUNCATED_SOURCE);

    expect(result.status).toBe("rejected_incomplete_source");
    const after = await repo.getMessage(id);
    expect(after!.bodyText).toBe(before!.bodyText); // untouched
    const auditRows = (repo as any).q("SELECT * FROM audit_events WHERE entity_id = ?").all(id) as unknown[];
    expect(auditRows.length).toBe(0); // no backup written for a rejected repair
  });

  it("decodes complete source correctly, preserves the original value, and updates body_text exactly once", async () => {
    const originalGarbled = "------=_Part_test_12345\r\nContent-Type: text/plain;charset=UTF-8\r\nraw-mime-leak";
    const id = await makeThreadAndMessage(originalGarbled);

    const result = await repairMessageFromRawSource(id, COMPLETE_SOURCE);

    expect(result.status).toBe("repaired");
    const after = await repo.getMessage(id);
    expect(after!.bodyText).toContain("Thanks for the enquiry");
    expect(after!.bodyText).not.toContain("Content-Type:");
    expect(after!.bodyText).not.toContain("�");

    // The pre-repair value must be preserved before the overwrite.
    const auditRows = (repo as any).q("SELECT * FROM audit_events WHERE entity_id = ? AND action = 'mime_repair_backup'").all(id) as any[];
    expect(auditRows.length).toBe(1);
    const metadata = JSON.parse(auditRows[0].metadata);
    expect(metadata.previous_body_text).toBe(originalGarbled);
  });

  it("is a no-op when the stored value is already identical to the decoded result", async () => {
    const parsed = await (await import("@/server/email/mime-parser")).parseMimeEmail(COMPLETE_SOURCE);
    const id = await makeThreadAndMessage(parsed.bodyText);

    const result = await repairMessageFromRawSource(id, COMPLETE_SOURCE);

    expect(result.status).toBe("already_clean");
    const auditRows = (repo as any).q("SELECT * FROM audit_events WHERE entity_id = ?").all(id) as unknown[];
    expect(auditRows.length).toBe(0); // nothing to back up when nothing changed
  });

  it("rejects (does not save) if decoding complete source somehow still yields corrupted output", async () => {
    const id = await makeThreadAndMessage("placeholder");
    // A "complete" source (matched boundary) whose declared part is binary
    // garbage that cannot decode to clean text under any charset.
    const bogusBoundary = "----=_Part_bogus";
    const bogusSource =
      `Content-Type: multipart/mixed; boundary="${bogusBoundary}"\r\n\r\n` +
      `--${bogusBoundary}\r\n` +
      `Content-Type: text/plain;charset=UTF-8\r\n` +
      `Content-Transfer-Encoding: base64\r\n\r\n` +
      Buffer.from([0xff, 0xfe, 0xfd, 0xfc, 0xfb, 0xfa, 0xf9, 0xf8]).toString("base64") +
      `\r\n--${bogusBoundary}--\r\n`;

    const result = await repairMessageFromRawSource(id, bogusSource);

    expect(result.status).toBe("rejected_output_still_corrupted");
    const after = await repo.getMessage(id);
    expect(after!.bodyText).toBe("placeholder"); // untouched
  });
});
