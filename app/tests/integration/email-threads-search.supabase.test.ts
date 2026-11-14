/**
 * Live Supabase driver regression test — found during the Inbox production
 * acceptance audit: listThreads' search (`q`) filter used a PostgREST
 * resource embed (`contacts.full_name`/`contacts.email` inside `.or()`),
 * which PostgREST cannot parse for an embedded/joined table. Every search
 * — any non-empty term, with or without other filters — threw
 * "failed to parse logic tree" against the real project. The sqlite driver
 * was never affected (plain SQL JOIN), which is why this went uncaught
 * until the Inbox redesign added the first working search UI to exercise it.
 *
 * Fix: resolve matching contacts first, then OR against plain local columns
 * (subject, contact_id) on email_threads itself.
 *
 * Skipped unless RUN_SUPABASE_TESTS=1 and Supabase env vars are present.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SupabaseRepository } from "@/server/db/supabase";
import type { Brand } from "@/server/db/types";
import { loadEnvFiles } from "../../scripts/lib/load-env";

loadEnvFiles();

const RUN = process.env.RUN_SUPABASE_TESTS === "1";
const URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const ready = RUN && !!URL && !!SERVICE;

describe.skipIf(!ready)("SupabaseRepository.listThreads search (live project)", () => {
  let repo: SupabaseRepository;
  let brand: Brand;
  let threadId: string | null = null;
  let setupError: string | null = null;
  const marker = `regression-search-${Date.now()}`;

  beforeAll(async () => {
    try {
      repo = new SupabaseRepository(URL, SERVICE);
      const b = await repo.getBrand("soley-b2b");
      if (!b) throw new Error("seed brand missing");
      brand = b;
      threadId = await repo.createThread({
        brandId: brand.id, mailboxId: null, contactId: null, companyId: null,
        campaignId: null, recipientId: null, subject: marker, status: "open",
        assignedTo: null, starred: false, needsAttention: false, isRead: true,
        lastMessageAt: new Date().toISOString(),
      });
    } catch (err) {
      setupError = err instanceof Error ? err.message.slice(0, 300) : String(err);
      console.warn(`[email-threads-search] skipping live tests — setup failed: ${setupError}`);
    }
  }, 60000);

  afterAll(async () => {
    if (threadId) await (repo as any).sb?.from("email_threads").delete().eq("id", threadId);
  });

  it("searches by subject without throwing (previously always threw)", async ({ skip }) => {
    if (setupError) skip();
    const { items } = await repo.listThreads(brand.id, { q: marker, limit: 10 });
    expect(items.some((t) => t.id === threadId)).toBe(true);
  });

  it("combines search with a status filter without throwing", async ({ skip }) => {
    if (setupError) skip();
    const { items } = await repo.listThreads(brand.id, { q: marker, status: "open", limit: 10 });
    expect(items.some((t) => t.id === threadId)).toBe(true);
  });

  it("returns zero results (not an error) for a non-matching term", async ({ skip }) => {
    if (setupError) skip();
    const { items, total } = await repo.listThreads(brand.id, { q: "definitely-not-a-real-match-xyz", limit: 10 });
    expect(total).toBe(items.length);
    expect(items.some((t) => t.id === threadId)).toBe(false);
  });

  it("does not choke on PostgREST-reserved characters in the search term", async ({ skip }) => {
    if (setupError) skip();
    await expect(repo.listThreads(brand.id, { q: "[E2E-TEST] (reply), 100%", limit: 10 })).resolves.toBeDefined();
  });
});
