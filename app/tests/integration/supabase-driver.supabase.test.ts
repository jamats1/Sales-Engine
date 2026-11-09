/**
 * Live Supabase driver regression tests — runs against the real project with
 * the service-role key (repository pattern, not the app driver setting).
 * Skipped unless RUN_SUPABASE_TESTS=1 and Supabase env vars are present.
 *
 * Regression covered: listContacts previously used a PostgREST resource
 * embed (`companies(display_name)`) that fails because contacts has no
 * direct FK to companies. The fix joins company names in application code.
 * These tests would throw on the old implementation.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { SupabaseRepository } from "@/server/db/supabase";
import type { Brand } from "@/server/db/types";
import { loadEnvFiles } from "../../scripts/lib/load-env";

loadEnvFiles();

const RUN = process.env.RUN_SUPABASE_TESTS === "1";
const URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const ready = RUN && !!URL && !!SERVICE;

describe.skipIf(!ready)("SupabaseRepository.listContacts (live project)", () => {
  let repo: SupabaseRepository;
  let soley: Brand;
  let huanda: Brand;
  let setupError: string | null = null;

  beforeAll(async () => {
    try {
      repo = new SupabaseRepository(URL, SERVICE);
      const s = await repo.getBrand("soley-b2b");
      const h = await repo.getBrand("huanda-shop");
      if (!s || !h) throw new Error("seed brands missing");
      soley = s;
      huanda = h;
    } catch (err) {
      setupError = err instanceof Error ? err.message.slice(0, 300) : String(err);
      console.warn(`[supabase-driver] skipping live tests — setup failed: ${setupError}`);
    }
  }, 60000);

  it("lists contacts without the failing PostgREST embed", async ({ skip }) => {
    if (setupError) skip();
    const { items, total } = await repo.listContacts(soley.id, { limit: 5, offset: 0 });
    expect(total).toBeGreaterThanOrEqual(items.length);
    expect(items.length).toBeLessThanOrEqual(5);
    for (const c of items) {
      expect(c.brandId).toBe(soley.id);
      // companyName joined in application code (may be null only if orphaned)
      expect("companyName" in c).toBe(true);
      expect(Array.isArray(c.flags)).toBe(true);
    }
  }, 60000);

  it("paginates with limit/offset without overlapping rows", async ({ skip }) => {
    if (setupError) skip();
    const page1 = await repo.listContacts(soley.id, { limit: 5, offset: 0 });
    if (page1.total <= 5) return; // not enough rows to test overlap meaningfully
    const page2 = await repo.listContacts(soley.id, { limit: 5, offset: 5 });
    const ids1 = new Set(page1.items.map((c) => c.id));
    for (const c of page2.items) expect(ids1.has(c.id)).toBe(false);
  }, 60000);

  it("filters by reviewStatus", async ({ skip }) => {
    if (setupError) skip();
    const { items } = await repo.listContacts(soley.id, { reviewStatus: "pending", limit: 10 });
    for (const c of items) expect(c.reviewStatus).toBe("pending");
  }, 60000);

  it("filters by companyId", async ({ skip }) => {
    if (setupError) skip();
    const any = await repo.listContacts(soley.id, { limit: 1 });
    if (any.items.length === 0) return;
    const companyId = any.items[0]!.companyId;
    const { items, total } = await repo.listContacts(soley.id, { companyId, limit: 50 });
    expect(total).toBeGreaterThanOrEqual(1);
    for (const c of items) expect(c.companyId).toBe(companyId);
  }, 60000);

  it("keeps brands isolated", async ({ skip }) => {
    if (setupError) skip();
    const s = await repo.listContacts(soley.id, { limit: 50 });
    const h = await repo.listContacts(huanda.id, { limit: 50 });
    for (const c of s.items) expect(c.brandId).toBe(soley.id);
    for (const c of h.items) expect(c.brandId).toBe(huanda.id);
  }, 60000);
});

describe.skipIf(!ready)("SupabaseRepository.upsertTenderRelevance (live, FIX 1)", () => {
  let repo: SupabaseRepository;
  let soley: Brand;
  let setupError: string | null = null;
  const tag = `fix1-${Date.now().toString(36)}`;

  beforeAll(async () => {
    try {
      repo = new SupabaseRepository(URL, SERVICE);
      const s = await repo.getBrand("soley-b2b");
      if (!s) throw new Error("seed brand missing");
      soley = s;
    } catch (err) {
      setupError = err instanceof Error ? err.message.slice(0, 300) : String(err);
      console.warn(`[fix1-live] skipping — setup failed: ${setupError}`);
    }
  }, 60000);

  it("preserves accepted, dismissed and reviewed on rerun; only inserts default to new", async ({ skip }) => {
    if (setupError) skip();
    const statuses = ["accepted", "dismissed", "reviewed"] as const;
    for (const [i, status] of statuses.entries()) {
      const { tender } = await repo.upsertTender({
        portal: "fixture", portalTenderId: `${tag}-${i}`, tenderRef: `${tag}/${i}`,
        ocid: null, title: `FIX1 live fixture ${i}`, description: null,
        procuringEntity: "FIX1 Fixture Entity", companyId: null,
        countryCode: "ZA", province: null, category: "Fixture",
        procurementType: null, status: "published",
        publishedAt: null, closingAt: null, estimatedValue: null, currency: null,
        tenderUrl: null, contactName: null, contactEmail: null, contactPhone: null,
      });
      const rel = await repo.upsertTenderRelevance({
        tenderId: tender.id, brandId: soley.id,
        matchedCategories: ["Fixture"], matchedKeywords: ["k1"],
        relevance: "high", explanation: "first", status: "new",
      });
      expect(rel.status).toBe("new");
      await repo.setTenderRelevanceStatus(soley.id, rel.id, status);

      // The exact call a discovery rerun makes — previously reset status to "new".
      const again = await repo.upsertTenderRelevance({
        tenderId: tender.id, brandId: soley.id,
        matchedCategories: ["Fixture", "Second"], matchedKeywords: ["k1", "k2"],
        relevance: "medium", explanation: "second", status: "new",
      });
      expect(again.id).toBe(rel.id);
      expect(again.status).toBe(status); // human decision preserved
      expect(again.matchedKeywords).toEqual(["k1", "k2"]);
      expect(again.relevance).toBe("medium");

      // Cleanup this fixture (service role bypasses RLS).
      const { createClient } = await import("@supabase/supabase-js");
      const sb = createClient(URL, SERVICE, { auth: { persistSession: false } });
      await sb.from("tender_brand_relevance").delete().eq("id", rel.id);
      await sb.from("tenders").delete().eq("id", tender.id);
    }
  }, 90000);
});
