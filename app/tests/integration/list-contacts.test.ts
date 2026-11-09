/**
 * SQLite regression tests for listContacts: pagination, filtering, sorting
 * and brand isolation. Mirrors the live Supabase driver tests in
 * supabase-driver.supabase.test.ts so both drivers are held to the same
 * contract (the PostgREST embed failure only existed on Supabase, but the
 * behavioral contract is shared).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import type { Brand } from "@/server/db/types";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";

let repo: SqliteRepository;
let soley: Brand;
let huanda: Brand;
let companyA = "";

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  const ids = await seedBrands(repo);
  soley = (await repo.getBrand(ids.soleyId))!;
  huanda = (await repo.getBrand(ids.huandaId))!;

  const mk = async (name: string, domain: string, brand: Brand) => {
    const c = await repo.insertCompany({
      canonicalName: name.toLowerCase(), displayName: name, normalizedDomain: domain,
      website: `https://${domain}`, countryCode: "KE", industry: null,
      description: null, buyerType: null, buyingSignal: null,
    });
    await repo.upsertBrandCompany({
      brandId: brand.id, companyId: c.id, status: "new", fitScore: 50, confidence: 50,
      scoreExplanation: null, flags: [], notes: null,
    });
    return c.id;
  };
  companyA = await mk("List Test Alpha", "list-alpha.test", soley);
  const companyB = await mk("List Test Beta", "list-beta.test", soley);
  const companyH = await mk("List Test Huanda", "list-huanda.test", huanda);

  const src = await repo.insertSource({
    provider: "test", sourceUrl: "https://list-alpha.test/team", title: "Team",
    sourceType: "contact_discovery", usageRights: null, jobId: null,
  });
  // 7 contacts across 2 Soley companies, mixed review statuses.
  for (let i = 1; i <= 5; i++) {
    await repo.createContact({
      brandId: soley.id, companyId: companyA, fullName: `Alpha Person ${i}`,
      role: null, department: null, profileUrl: null,
      email: `alpha${i}@list-alpha.test`, emailStatus: "found", emailSourceId: src.id,
      verificationProvider: null, verifiedAt: null, influence: null,
      confidence: "medium", sourceId: src.id,
      reviewStatus: i <= 3 ? "pending" : "approved", phone: null, discoveredBy: "test",
    });
  }
  for (const [name, companyId] of [["Beta Person", companyB], ["Huanda Person", companyH]] as const) {
    await repo.createContact({
      brandId: companyId === companyH ? huanda.id : soley.id,
      companyId, fullName: name, role: null, department: null, profileUrl: null,
      email: null, emailStatus: "unknown", emailSourceId: null,
      verificationProvider: null, verifiedAt: null, influence: null,
      confidence: "low", sourceId: src.id, reviewStatus: "pending",
      phone: null, discoveredBy: "test",
    });
  }
});

afterAll(() => repo.close());

describe("listContacts contract (sqlite)", () => {
  it("paginates with limit/offset without overlap", async () => {
    const page1 = await repo.listContacts(soley.id, { limit: 4, offset: 0 });
    const page2 = await repo.listContacts(soley.id, { limit: 4, offset: 4 });
    expect(page1.total).toBe(6);
    expect(page1.items).toHaveLength(4);
    expect(page2.items).toHaveLength(2);
    const ids1 = new Set(page1.items.map((c) => c.id));
    for (const c of page2.items) expect(ids1.has(c.id)).toBe(false);
  });

  it("filters by reviewStatus", async () => {
    const pending = await repo.listContacts(soley.id, { reviewStatus: "pending" });
    expect(pending.total).toBe(4); // 3 alpha + 1 beta
    expect(pending.items.every((c) => c.reviewStatus === "pending")).toBe(true);
    const approved = await repo.listContacts(soley.id, { reviewStatus: "approved" });
    expect(approved.total).toBe(2);
  });

  it("filters by companyId and joins the company name", async () => {
    const { items, total } = await repo.listContacts(soley.id, { companyId: companyA });
    expect(total).toBe(5);
    for (const c of items) {
      expect(c.companyId).toBe(companyA);
      expect(c.companyName).toBe("List Test Alpha");
      expect(Array.isArray(c.flags)).toBe(true);
    }
  });

  it("keeps brands isolated", async () => {
    const h = await repo.listContacts(huanda.id, {});
    expect(h.total).toBe(1);
    expect(h.items.every((c) => c.brandId === huanda.id)).toBe(true);
    const s = await repo.listContacts(soley.id, {});
    expect(s.items.every((c) => c.brandId === soley.id)).toBe(true);
  });
});
