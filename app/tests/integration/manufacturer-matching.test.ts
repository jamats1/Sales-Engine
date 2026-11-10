/**
 * Stage 3d integration tests (in-memory SQLite):
 *  - manufacturer seeding: company dedupe (domain / name+country), role evidence
 *  - CSV import: valid rows, unknown category rejected, bad rows collected
 *  - match generation: category pre-filter, deterministic scores,
 *    human review status preserved on re-score, brands independent
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import {
  importManufacturerCsv, registerManufacturerCapability,
} from "@/server/matching/seeding";
import { generateMatchesForRequirement } from "@/server/matching/engine";
import type { Brand, ProductRequirement } from "@/server/db/types";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";

let repo: SqliteRepository;
let soley: Brand;
let huanda: Brand;
let sourceId: string;
let requirement: ProductRequirement;

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  const ids = await seedBrands(repo);
  soley = (await repo.getBrand(ids.soleyId))!;
  huanda = (await repo.getBrand(ids.huandaId))!;
  const src = await repo.insertSource({
    provider: "manual", sourceUrl: "https://example.com/mfg-research",
    title: "Manufacturer research", sourceType: "manual", usageRights: null, jobId: null,
  });
  sourceId = src.id;

  const buyer = await repo.insertCompany({
    canonicalName: "match test buyer", displayName: "Match Buyer",
    normalizedDomain: null, website: null, countryCode: "ZA", industry: null,
    description: null, buyerType: null, buyingSignal: null,
  });
  const { requirement: r } = await repo.upsertProductRequirement({
    identityKey: "match-req-1", buyerCompanyId: buyer.id, awardLotId: null,
    categorySlug: "industrial-machinery", description: "Centrifugal pumps",
    specifications: { certifications: ["ISO 9001"] }, quantity: 500, unit: "units",
    targetPrice: 100, currency: "USD", targetDeliveryDate: "2027-03-01",
    demandClass: "publicly_announced", sourceId,
  });
  requirement = r;
});

afterAll(() => repo.close());

describe("manufacturer seeding", () => {
  it("registers a capability with role evidence; dedupes by domain", async () => {
    const first = await registerManufacturerCapability(repo, {
      companyName: "Shanghai Pump Works", website: "https://shanghaipump.cn",
      countryCode: "CN", categorySlug: "industrial-machinery",
      attributes: {
        factoryCountry: "CN", certifications: ["ISO 9001", "CE"],
        monthlyCapacity: 5000, moq: 50, leadTimeDays: 25,
        shippingOptions: ["sea", "FOB"], exportCountries: ["ZA", "KE"],
        priceIndication: 88, priceCurrency: "USD",
      },
    }, sourceId);
    expect(first.companyCreated).toBe(true);

    const again = await registerManufacturerCapability(repo, {
      companyName: "SHANGHAI PUMP WORKS LTD", website: "https://www.shanghaipump.cn",
      countryCode: "CN", categorySlug: "industrial-machinery",
      attributes: { leadTimeDays: 22 },
    }, sourceId);
    expect(again.companyCreated).toBe(false); // same domain → same company
    expect(again.capability.companyId).toBe(first.capability.companyId);

    const roles = await repo.listCompanyRoles(first.capability.companyId);
    expect(roles.some((r) => r.role === "manufacturer" && r.sourceId === sourceId)).toBe(true);
  });

  it("CSV import: valid rows in, unknown category and bad rows collected", async () => {
    const csv = [
      "company_name,website,country_code,category_slug,certifications,moq,lead_time_days",
      "Ningbo Flow Tech,https://nbflow.cn,CN,industrial-machinery,ISO 9001|CE,20,30",
      "Bad Category Co,,CN,rockets,ISO 9001,10,10",
      ",https://noname.cn,CN,industrial-machinery,,,",
    ].join("\n");
    const result = await importManufacturerCsv(repo, csv, sourceId);
    expect(result.imported).toBe(1);
    expect(result.companiesCreated).toBe(1);
    expect(result.errors).toHaveLength(2);
    expect(result.errors[0]!.error).toContain("unknown category_slug");
    expect(result.errors[1]!.error).toContain("companyName");
  });
});

describe("match generation", () => {
  it("scores only same-category manufacturers; both brands matched independently", async () => {
    // A furniture manufacturer must NOT be matched to a machinery requirement
    await registerManufacturerCapability(repo, {
      companyName: "Foshan Furniture Co", countryCode: "CN",
      categorySlug: "furniture-homeware", attributes: {},
    }, sourceId);

    const summary = await generateMatchesForRequirement(repo, soley, requirement.id);
    // Shanghai Pump Works + Ningbo Flow Tech — not the furniture company
    expect(summary.evaluated).toBe(2);
    expect(summary.created).toBe(2);
    const scores = summary.matches.map((m) => m.matchScore);
    expect(Math.max(...scores.map((s) => s ?? 0))).toBeGreaterThan(70); // Shanghai is strong
    for (const m of summary.matches) {
      expect(m.status).toBe("new");
      expect(m.matchExplanation.factors).toBeTruthy();
    }

    const huandaSummary = await generateMatchesForRequirement(repo, huanda, requirement.id);
    expect(huandaSummary.created).toBe(2); // brand-independent rows
  });

  it("re-scoring preserves the human review status", async () => {
    const { items } = await repo.listSupplierMatches(soley.id, { requirementId: requirement.id });
    const accepted = items[0]!;
    await repo.setSupplierMatchStatus(soley.id, accepted.id, "accepted");

    const rerun = await generateMatchesForRequirement(repo, soley, requirement.id);
    expect(rerun.created).toBe(0);
    expect(rerun.updated).toBe(2);
    const after = (await repo.listSupplierMatches(soley.id, { requirementId: requirement.id }))
      .items.find((m) => m.id === accepted.id)!;
    expect(after.status).toBe("accepted"); // human decision survived

    // Huanda's rows are untouched by Soley's review
    const huandaItems = (await repo.listSupplierMatches(huanda.id, { requirementId: requirement.id })).items;
    expect(huandaItems.every((m) => m.status === "new")).toBe(true);
  });
});
