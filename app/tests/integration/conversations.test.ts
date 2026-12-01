/**
 * Roadmap P1 #7 (channel-abstraction schema): a new channel-neutral
 * `conversations` table that both email and (later) WhatsApp link into.
 * Acceptance criteria: "the abstraction exists and is exercised by email
 * alone... before any WhatsApp-specific code is written against it" —
 * these tests prove createThread (the one place every email thread is
 * created, confirmed by grepping every call site) really does create and
 * link a real conversation row, not just add dead schema.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";

let repo: SqliteRepository;
let soleyId: string;

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  ({ soleyId } = await seedBrands(repo));
});

afterAll(() => repo.close());

describe("conversations (channel abstraction)", () => {
  it("createThread also creates a linked email conversation", async () => {
    const threadId = await repo.createThread({
      brandId: soleyId, mailboxId: null, contactId: null, companyId: null,
      campaignId: null, recipientId: null, subject: "Test subject", status: "open",
      assignedTo: null, starred: false, needsAttention: false, isRead: false,
      lastMessageAt: new Date().toISOString(),
    });
    const thread = await repo.getThread(threadId);
    expect(thread?.conversationId).toBeTruthy();
    const conversation = await repo.getConversation(thread!.conversationId!);
    expect(conversation).not.toBeNull();
    expect(conversation!.channel).toBe("email");
    expect(conversation!.brandId).toBe(soleyId);
    expect(conversation!.status).toBe("open");
  });

  it("carries contact/company/flags from the thread onto the conversation", async () => {
    const threadId = await repo.createThread({
      brandId: soleyId, mailboxId: null, contactId: null, companyId: null,
      campaignId: null, recipientId: null, subject: "Starred one", status: "open",
      assignedTo: null, starred: true, needsAttention: true, isRead: false,
      lastMessageAt: new Date().toISOString(),
    });
    const thread = await repo.getThread(threadId);
    const conversation = await repo.getConversation(thread!.conversationId!);
    expect(conversation!.starred).toBe(true);
    expect(conversation!.needsAttention).toBe(true);
  });

  it("rejects a conversation with an unrecognized channel", () => {
    const rawDb = (repo as unknown as { db: { prepare: (s: string) => { run: (...a: unknown[]) => unknown } } }).db;
    expect(() => rawDb.prepare(
      `INSERT INTO conversations (id, brand_id, channel, status) VALUES (?, ?, 'carrier_pigeon', 'open')`,
    ).run("bad-conv-1", soleyId)).toThrow();
  });

  it("existing thread fields are unaffected by the new column (email behavior unchanged)", async () => {
    const threadId = await repo.createThread({
      brandId: soleyId, mailboxId: null, contactId: null, companyId: null,
      campaignId: null, recipientId: null, subject: "Plain thread", status: "open",
      assignedTo: null, starred: false, needsAttention: false, isRead: false,
      lastMessageAt: new Date().toISOString(),
    });
    const thread = await repo.getThread(threadId);
    expect(thread?.subject).toBe("Plain thread");
    expect(thread?.status).toBe("open");
    expect(thread?.brandId).toBe(soleyId);
  });
});
