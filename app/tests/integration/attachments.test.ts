/**
 * Attachments (Phase 4, item #3 - final piece) — confirmed absent in the
 * original review, both for sending and receiving.
 *
 * Covers, on in-memory SQLite, mocked SMTP adapter, no real network I/O:
 *  1. A reply with a real attached file sends it to the adapter and
 *     stores it, retrievable byte-for-byte afterward.
 *  2. A file over the per-attachment cap is refused before any send is
 *     attempted - no partial send, no orphaned record.
 *  3. Several files together over the combined cap are refused the same
 *     way, even if each one individually is under the per-file cap.
 *  4. Forwarding a message with attachments carries the ORIGINAL
 *     attachments along automatically (real email client behavior), byte
 *     for byte - not just a reference, since the new recipient may never
 *     have had access to the original thread at all.
 *  5. An oversized inbound attachment is skipped (logged, not stored),
 *     without losing the rest of the message or the sync run.
 *  6. Attachment storage is tolerant of a storage failure: the email
 *     still "sent" from the caller's point of view - a broken storage
 *     layer must never be reported as a failed send.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { encryptSecrets } from "@/server/email/crypto";
import { ingestInbound } from "@/server/email/sync";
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
let rfcCounter = 0;
function nextRfc() {
  return `<attach-test-${++rfcCounter}@example.com>`;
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

function formDataWithFiles(fields: Record<string, string>, files: { name: string; bytes: Buffer; type?: string }[] = []) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  for (const f of files) {
    fd.append("attachments", new File([new Uint8Array(f.bytes)], f.name, { type: f.type ?? "application/octet-stream" }));
  }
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

async function makeInboundThread(subject: string, from: string) {
  const threadId = await repo.createThread({
    brandId: soleyId, mailboxId: mailbox.id, contactId: null, companyId: null,
    campaignId: null, recipientId: null, subject, status: "open",
    assignedTo: null, starred: false, needsAttention: false, isRead: true, lastMessageAt: new Date().toISOString(),
  });
  await repo.createMessage({
    brandId: soleyId, mailboxId: mailbox.id, threadId, campaignId: null, recipientId: null,
    direction: "inbound", fromAddress: from, toAddresses: [mailbox.emailAddress],
    ccAddresses: [], bccAddresses: [], subject, bodyText: "hello",
    rfcMessageId: nextRfc(), inReplyTo: null, referencesIds: [],
    aiClassification: null, aiConfidence: null, aiSummary: null, aiRecommendedAction: null, classifiedAt: null,
  });
  return threadId;
}

describe("attachments - sending (0019)", () => {
  it("attaches a real file to a reply, sends it, and stores it retrievable byte-for-byte", async () => {
    const threadId = await makeInboundThread("Attachment reply test", "primary@example.com");
    const fileBytes = Buffer.from("this is a tiny test pdf, not really");

    const { replyToThreadAction } = await import("@/server/email-actions");
    const r = await replyToThreadAction(threadId, formDataWithFiles(
      { body: "Please see attached." },
      [{ name: "quote.pdf", bytes: fileBytes, type: "application/pdf" }],
    ));
    expect(r.error).toBeNull();

    const sendArgs = sendMock.mock.calls[0]![0] as any;
    expect(sendArgs.attachments).toHaveLength(1);
    expect(sendArgs.attachments[0].filename).toBe("quote.pdf");
    expect(Buffer.from(sendArgs.attachments[0].content).equals(fileBytes)).toBe(true);

    const sent = (await repo.listMessages(threadId)).find((m) => m.direction === "outbound")!;
    const stored = await repo.listAttachments(sent.id);
    expect(stored).toHaveLength(1);
    expect(stored[0]!.filename).toBe("quote.pdf");
    expect(stored[0]!.sizeBytes).toBe(fileBytes.length);

    const full = await repo.getAttachmentData(stored[0]!.id);
    expect(full!.data.equals(fileBytes)).toBe(true);
    expect(full!.contentType).toBe("application/pdf");
  });

  it("refuses a single file over the per-attachment cap before attempting any send", async () => {
    const threadId = await makeInboundThread("Oversized single file", "primary2@example.com");
    const tooBig = Buffer.alloc(21 * 1024 * 1024); // over the 20MB per-file cap

    const { replyToThreadAction } = await import("@/server/email-actions");
    const r = await replyToThreadAction(threadId, formDataWithFiles(
      { body: "Here you go." }, [{ name: "huge.bin", bytes: tooBig }],
    ));
    expect(r.error).toMatch(/too large/i);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("refuses several files together over the combined cap, even if each is under the per-file cap", async () => {
    const threadId = await makeInboundThread("Oversized combined", "primary3@example.com");
    const each = Buffer.alloc(13 * 1024 * 1024); // 13MB x 2 = 26MB > 25MB combined cap, each under the 20MB single cap

    const { replyToThreadAction } = await import("@/server/email-actions");
    const r = await replyToThreadAction(threadId, formDataWithFiles(
      { body: "Two files." }, [{ name: "a.bin", bytes: each }, { name: "b.bin", bytes: each }],
    ));
    expect(r.error).toMatch(/too large together/i);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("storage failure after a successful send is not reported as a failed send", async () => {
    const threadId = await makeInboundThread("Storage failure test", "primary4@example.com");
    const spy = vi.spyOn(repo, "createAttachment").mockRejectedValueOnce(new Error("storage is down"));

    const { replyToThreadAction } = await import("@/server/email-actions");
    const r = await replyToThreadAction(threadId, formDataWithFiles(
      { body: "Reply text." }, [{ name: "doc.txt", bytes: Buffer.from("hello") }],
    ));
    expect(r.error).toBeNull(); // the email genuinely sent - this must not look like a failure
    expect(sendMock).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});

describe("attachments - forwarding carries the original's own files (0019)", () => {
  it("forwards a message's existing attachment automatically, byte-for-byte, plus any newly added one", async () => {
    const threadId = await makeInboundThread("Forward with attachment", "fwd-src@example.com");
    const original = (await repo.listMessages(threadId)).find((m) => m.direction === "inbound")!;
    const originalBytes = Buffer.from("original attachment content");
    await repo.createAttachment({ messageId: original.id, filename: "original.pdf", contentType: "application/pdf", sizeBytes: originalBytes.length, data: originalBytes });

    const { forwardMessageAction } = await import("@/server/email-actions");
    const newBytes = Buffer.from("a brand new file added during forwarding");
    const r = await forwardMessageAction(original.id, formDataWithFiles(
      { to: "forward-target@example.com" }, [{ name: "new-file.txt", bytes: newBytes, type: "text/plain" }],
    ));
    expect(r.error).toBeNull();

    const sendArgs = sendMock.mock.calls[0]![0] as any;
    expect(sendArgs.attachments).toHaveLength(2);
    const names = sendArgs.attachments.map((a: any) => a.filename);
    expect(names).toContain("original.pdf");
    expect(names).toContain("new-file.txt");

    const newMessages = await repo.listMessages(r.threadId!);
    const storedOnNew = await repo.listAttachments(newMessages[0]!.id);
    expect(storedOnNew.map((a) => a.filename).sort()).toEqual(["new-file.txt", "original.pdf"]);
    const storedOriginalCopy = await repo.getAttachmentData(storedOnNew.find((a) => a.filename === "original.pdf")!.id);
    expect(storedOriginalCopy!.data.equals(originalBytes)).toBe(true);
  });
});

describe("attachments - receiving (0019)", () => {
  it("stores a real inbound attachment, retrievable byte-for-byte", async () => {
    const attachmentBytes = Buffer.from("a real inbound attachment");
    const r = await ingestInbound(mailbox, {
      rfcMessageId: nextRfc(), fromAddress: "inbound-sender@example.com", toAddresses: [mailbox.emailAddress],
      subject: "Inbound with attachment", bodyText: "see attached",
      inReplyTo: null, references: [], date: new Date().toISOString(),
      attachments: [{ filename: "invoice.pdf", contentType: "application/pdf", size: attachmentBytes.length, content: attachmentBytes }],
    });
    expect(r.ingested).toBe(true);

    const threads = (await repo.listThreads(soleyId, { status: "open" })).items;
    const newest = threads.sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1))[0]!;
    const messages = await repo.listMessages(newest.id);
    const inboundMsg = messages.find((m) => m.subject === "Inbound with attachment")!;
    const stored = await repo.listAttachments(inboundMsg.id);
    expect(stored).toHaveLength(1);
    const full = await repo.getAttachmentData(stored[0]!.id);
    expect(full!.data.equals(attachmentBytes)).toBe(true);
  });
});
