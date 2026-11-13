/**
 * Inbound IMAP sync was silently stuck for ~11h on both production
 * mailboxes: adapters.ts's receiveSince() ran a sequence-number SEARCH
 * (ImapFlow's default), but this provider (Dovecot, observed on
 * imap.hostinger.com) caches a per-session EXISTS/sequence-number count
 * that lags behind mail delivered moments earlier — so the search silently
 * stopped returning anything past that stale count, while health stayed
 * "ok" and a direct UID FETCH for the same messages still worked fine.
 *
 * This proves the fix: receiveSince must search (and track its cursor) by
 * UID, never by sequence number, and must never get permanently stuck
 * behind a UIDVALIDITY change or a single unfetchable message.
 */
import { describe, expect, it, vi } from "vitest";
import type { EmailMailbox, MailboxSecrets } from "@/server/email/types";

type MockMessage = { uid: number; subject: string; from: string };

function makeMockImapFlow(opts: {
  realUids: number[];
  staleSeqCount: number; // simulates the provider's stale EXISTS
  uidValidity: bigint;
  unfetchableUids?: number[];
  messagesByUid: Map<number, MockMessage>;
}) {
  class MockImapFlow {
    async connect() {}
    async logout() {}
    async getMailboxLock(_path: string) {
      return { release: () => {} };
    }
    async status(_path: string, _query: unknown) {
      return { path: "INBOX", uidValidity: opts.uidValidity };
    }
    async search(_query: unknown, options?: { uid?: boolean }) {
      if (options?.uid) return [...opts.realUids];
      // Sequence-number search: bounded by the stale per-session count,
      // and sequence numbers are always contiguous 1..count.
      return Array.from({ length: Math.min(opts.staleSeqCount, opts.realUids.length) }, (_, i) => i + 1);
    }
    async fetchOne(uidStr: string, _fields: unknown, _opts: { uid: boolean }) {
      const uid = Number(uidStr);
      if (opts.unfetchableUids?.includes(uid)) return {};
      const m = opts.messagesByUid.get(uid);
      if (!m) return {};
      return {
        envelope: {
          messageId: `<${uid}@example.com>`,
          from: [{ address: m.from }],
          to: [{ address: "jama@soleyb2b.com" }],
          subject: m.subject,
          date: new Date().toISOString(),
        },
        source: Buffer.from(`From: ${m.from}\r\nTo: jama@soleyb2b.com\r\nSubject: ${m.subject}\r\n\r\nbody`),
      };
    }
  }
  return MockImapFlow;
}

function baseMailbox(): EmailMailbox {
  return {
    id: "mbx-1", brandId: "brand-1", name: "Test", emailAddress: "jama@soleyb2b.com",
    provider: "smtp", providerConfig: { imap_host: "imap.hostinger.com", imap_port: 993, imap_security: "ssl" },
    sendingStatus: "active", authStatus: "ok", health: "ok",
    dailyLimit: 50, hourlyLimit: 20, timezone: "UTC",
    lastSyncAt: null, syncBacklog: 0, bounceCount: 0, complaintCount: 0, createdAt: new Date().toISOString(),
  };
}
const secrets: MailboxSecrets = { imap_password: "x" };

describe("receiveSince — stale sequence-number SEARCH vs UID SEARCH", () => {
  it("finds new mail the provider's stale sequence count would otherwise hide", async () => {
    const messagesByUid = new Map<number, MockMessage>([
      [1, { uid: 1, subject: "old 1", from: "a@example.com" }],
      [2, { uid: 2, subject: "old 2", from: "b@example.com" }],
      [3, { uid: 3, subject: "old 3", from: "c@example.com" }],
      [60, { uid: 60, subject: "Re: Cans", from: "fran@vibekeen.com" }],
      [90, { uid: 90, subject: "Re: Internal QA test", from: "jama@soleyb2b.com" }],
    ]);
    vi.resetModules();
    vi.doMock("imapflow", () => ({
      ImapFlow: makeMockImapFlow({
        realUids: [1, 2, 3, 60, 90],
        staleSeqCount: 3, // the provider's cached count only knows about uid 1-3
        uidValidity: 1784368634n,
        messagesByUid,
      }),
    }));
    const { getAdapter } = await import("@/server/email/adapters");
    const adapter = getAdapter(baseMailbox(), secrets);
    const result = await adapter.receiveSince!("");

    const uidsReturned = result.messages.map((m) => m.rfcMessageId);
    expect(uidsReturned).toEqual(["<1@example.com>", "<2@example.com>", "<3@example.com>", "<60@example.com>", "<90@example.com>"]);
    expect(result.nextCursor).toBe("1784368634:90");
    expect(result.backlogRemaining).toBe(0);
    vi.doUnmock("imapflow");
  });

  it("resets the cursor when UIDVALIDITY changes instead of comparing unrelated UIDs", async () => {
    const messagesByUid = new Map<number, MockMessage>([
      [5, { uid: 5, subject: "post-rebuild mail", from: "x@example.com" }],
    ]);
    vi.resetModules();
    vi.doMock("imapflow", () => ({
      ImapFlow: makeMockImapFlow({
        realUids: [5],
        staleSeqCount: 1,
        uidValidity: 999n, // different from the stored cursor's validity below
        messagesByUid,
      }),
    }));
    const { getAdapter } = await import("@/server/email/adapters");
    const adapter = getAdapter(baseMailbox(), secrets);
    // Stored cursor claims validity 111 with lastUid 90 — if compared
    // naively, uid 5 (<= 90) would look "already seen" and be skipped.
    const result = await adapter.receiveSince!("111:90");

    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]?.rfcMessageId).toBe("<5@example.com>");
    expect(result.nextCursor).toBe("999:5");
    vi.doUnmock("imapflow");
  });

  it("advances past a UID that matches SEARCH but cannot be fetched, instead of wedging forever", async () => {
    const messagesByUid = new Map<number, MockMessage>([
      [10, { uid: 10, subject: "ok before ghost", from: "a@example.com" }],
      [12, { uid: 12, subject: "ok after ghost", from: "b@example.com" }],
    ]);
    vi.resetModules();
    vi.doMock("imapflow", () => ({
      ImapFlow: makeMockImapFlow({
        realUids: [10, 11, 12],
        staleSeqCount: 3,
        uidValidity: 1n,
        unfetchableUids: [11], // e.g. expunged between SEARCH and FETCH
        messagesByUid,
      }),
    }));
    const { getAdapter } = await import("@/server/email/adapters");
    const adapter = getAdapter(baseMailbox(), secrets);
    const result = await adapter.receiveSince!("1:9");

    expect(result.messages.map((m) => m.rfcMessageId)).toEqual(["<10@example.com>", "<12@example.com>"]);
    // Cursor must land past the ghost UID (12), not get stuck behind it (11).
    expect(result.nextCursor).toBe("1:12");
    vi.doUnmock("imapflow");
  });

  it("reports backlogRemaining when more than one batch's worth of new mail is waiting", async () => {
    const messagesByUid = new Map<number, MockMessage>();
    const uids: number[] = [];
    for (let i = 1; i <= 55; i++) {
      uids.push(i);
      messagesByUid.set(i, { uid: i, subject: `msg ${i}`, from: "a@example.com" });
    }
    vi.resetModules();
    vi.doMock("imapflow", () => ({
      ImapFlow: makeMockImapFlow({ realUids: uids, staleSeqCount: 55, uidValidity: 1n, messagesByUid }),
    }));
    const { getAdapter } = await import("@/server/email/adapters");
    const adapter = getAdapter(baseMailbox(), secrets);
    const result = await adapter.receiveSince!("1:0");

    expect(result.messages).toHaveLength(50); // per-cycle cap
    expect(result.backlogRemaining).toBe(5);
    expect(result.nextCursor).toBe("1:50");
    vi.doUnmock("imapflow");
  });
});
