/**
 * Live Supabase driver regression test — read-only.
 *
 * `listBrandCompanies` previously filtered the embedded `companies` resource
 * without an inner join. PostgREST then applied the company filter after
 * paginating `brand_companies`: page size 6 returned zero matching companies
 * and `total` counted every brand company, while a 1000-row export happened to
 * find the match. The global search API calls this method with limit 6, so
 * company results were empty in production. These tests exercise the real
 * PostgREST path and would fail on the old implementation.
 *
 * Skipped unless RUN_SUPABASE_TESTS=1 and Supabase env vars are present.
 * Only reads (listBrandCompanies / getBrand); no rows are written.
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

describe.skipIf(!ready)("SupabaseRepository.listBrandCompanies (live project)", () => {
  let repo: SupabaseRepository;
  let soley: Brand;
  let setupError: string | null = null;

  beforeAll(async () => {
    try {
      repo = new SupabaseRepository(URL, SERVICE);
      const s = await repo.getBrand("soley-b2b");
      if (!s) throw new Error("seed brand soley-b2b missing");
      soley = s;
    } catch (err) {
      setupError = err instanceof Error ? err.message.slice(0, 300) : String(err);
      console.warn(`[company-search-live] setup failed: ${setupError}`);
    }
  }, 60000);

  it("finds a company by text on a small page (the search-palette page size)", async ({ skip }) => {
    if (setupError) skip();
    const { items, total } = await repo.listBrandCompanies(soley.id, {
      q: "AARD",
      sort: "name",
      dir: "asc",
      limit: 6,
      offset: 0,
    });
    expect(items.some((c) => c.displayName === "AARD Mining Equipment")).toBe(true);
    expect(total).toBeGreaterThanOrEqual(1);
    expect(items.length).toBeLessThanOrEqual(6);
    for (const c of items) {
      const needle = "aard";
      const haystack = [c.displayName, c.normalizedDomain, c.description].filter(Boolean).join(" ").toLowerCase();
      expect(haystack).toContain(needle);
    }
  }, 60000);

  it("applies text filtering before pagination across multiple pages", async ({ skip }) => {
    if (setupError) skip();
    const first = await repo.listBrandCompanies(soley.id, { q: "Mining", limit: 6, offset: 0 });
    expect(first.items.length).toBeGreaterThan(0);
    expect(first.total).toBeGreaterThanOrEqual(first.items.length);
    for (const c of first.items) {
      const haystack = [c.displayName, c.normalizedDomain, c.description].filter(Boolean).join(" ").toLowerCase();
      expect(haystack).toContain("mining");
    }
    if (first.total > 6) {
      const second = await repo.listBrandCompanies(soley.id, { q: "Mining", limit: 6, offset: 6 });
      expect(second.total).toBe(first.total);
      const firstIds = new Set(first.items.map((c) => c.id));
      for (const c of second.items) expect(firstIds.has(c.id)).toBe(false);
    }
  }, 60000);

  it("counts and returns only the requested country (embedded filter is an inner join)", async ({ skip }) => {
    if (setupError) skip();
    const all = await repo.listBrandCompanies(soley.id, { limit: 1 });
    const za = await repo.listBrandCompanies(soley.id, { country: "ZA", limit: 3 });
    expect(za.items.length).toBeGreaterThan(0);
    expect(za.items.length).toBeLessThanOrEqual(3);
    for (const c of za.items) expect(c.countryCode).toBe("ZA");
    expect(za.total).toBeGreaterThanOrEqual(za.items.length);
    expect(za.total).toBeLessThan(all.total);
  }, 60000);

  it("applies industry filtering with a correctly reduced total", async ({ skip }) => {
    if (setupError) skip();
    const all = await repo.listBrandCompanies(soley.id, { limit: 1 });
    const mining = await repo.listBrandCompanies(soley.id, { industry: "Mining", limit: 6 });
    expect(mining.items.length).toBeGreaterThan(0);
    for (const c of mining.items) expect((c.industry ?? "").toLowerCase()).toContain("mining");
    expect(mining.total).toBeGreaterThanOrEqual(mining.items.length);
    expect(mining.total).toBeLessThan(all.total);
  }, 60000);

  it("keeps unfiltered listing and brand scope intact", async ({ skip }) => {
    if (setupError) skip();
    const page = await repo.listBrandCompanies(soley.id, { limit: 5 });
    expect(page.items.length).toBeGreaterThan(0);
    expect(page.items.length).toBeLessThanOrEqual(5);
    expect(page.total).toBeGreaterThanOrEqual(page.items.length);
    for (const c of page.items) expect(c.brandStatus).toBeTruthy();
  }, 60000);
});
