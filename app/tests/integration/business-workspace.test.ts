/**
 * Multi-business architecture (migration 0012, additive):
 *  - business creation with an extended profile round-trips on both the
 *    migration path and the repository interface (SQLite driver)
 *  - business isolation: the same global company carries independent
 *    per-business rows and scores (brand_companies PK is (brand, company))
 *  - cross-business scoring: computeFitScore evaluates the same company
 *    differently under different business target configurations
 *  - existing Soley B2B / Huanda Shop businesses are preserved untouched
 */
import { afterAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { businessProfileSchema, emptyBusinessProfile, slugifyBusinessName } from "@/server/business-profile";
import { computeFitScore } from "@/server/scoring/fitScore";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";

const emptyTarget = {
  positioning: "", geography: "", defaultCountries: [], industries: [],
  buyerTypes: [], industryKeywords: [], buyerKeywords: [], signalKeywords: [],
};
const weights = { industry: 30, buyerRole: 25, sourcing: 20, signal: 15, geography: 10 };

let repo: SqliteRepository;
let soleyId: string;
let huandaId: string;

async function makeBusiness(name: string, profile = emptyBusinessProfile) {
  return repo.upsertBrand({
    slug: slugifyBusinessName(name),
    name,
    domain: null,
    active: true,
    targetConfig: { ...emptyTarget },
    scoringConfig: { weights: { ...weights } },
    businessProfile: profile,
  });
}

describe("multi-business architecture (0012)", () => {
  afterAll(() => {
    setRepositoryForTesting(null);
    repo?.close();
  });

  it("preserves existing Soley B2B and Huanda Shop businesses", async () => {
    repo = new SqliteRepository(":memory:");
    setRepositoryForTesting(repo);
    ({ soleyId, huandaId } = await seedBrands(repo));
    const soley = await repo.getBrand("soley-b2b");
    const huanda = await repo.getBrand("huanda-shop");
    expect(soley?.name).toBe("Soley B2B");
    expect(huanda?.name).toBe("Huanda Shop");
  });

  it("creates a new business with an extended profile and round-trips it", async () => {
    const profile = businessProfileSchema.parse({
      businessModel: "distributor",
      description: "Pharmaceutical distribution across East Africa",
      products: ["oncology drugs", "cold-chain vaccines"],
      services: ["last-mile delivery"],
      targetCountries: ["KE", "TZ", "UG"],
      targetCustomerCategories: ["hospitals", "pharmacies"],
      buyerPersonas: ["procurement manager"],
      industries: ["pharmaceuticals"],
      preferredManufacturers: ["Pfizer"],
      competitors: ["MedSource"],
      excludedSectors: ["recreational"],
      regulatoryNotes: "Needs GDP certification",
      commercialObjectives: "30 hospital contracts in 12 months",
    });
    const id = await makeBusiness("Pharma Distribution EA", profile);
    const brand = await repo.getBrand(id);
    expect(brand?.slug).toBe("pharma-distribution-ea");
    expect(brand?.businessProfile?.businessModel).toBe("distributor");
    expect(brand?.businessProfile?.products).toContain("oncology drugs");
    expect(brand?.businessProfile?.targetCountries).toEqual(["KE", "TZ", "UG"]);
    expect(brand?.businessProfile?.regulatoryNotes).toContain("GDP");
  });

  it("updates one business profile without touching others", async () => {
    const id = await makeBusiness("Agri Equipment Ltd");
    await repo.updateBusinessProfile(id, businessProfileSchema.parse({
      businessModel: "manufacturer",
      products: ["tractors"],
    }));
    const updated = await repo.getBrand(id);
    const untouched = await repo.getBrand("soley-b2b");
    expect(updated?.businessProfile?.businessModel).toBe("manufacturer");
    expect(updated?.businessProfile?.products).toEqual(["tractors"]);
    expect(untouched?.businessProfile?.businessModel).toBeUndefined();
  });

  it("keeps the same company independent per business (scores never reused)", async () => {
    const machinery = await makeBusiness("Industrial Machinery BV");
    const household = await makeBusiness("Household Storage Co");
    const company = await repo.insertCompany({
      canonicalName: "katanga mining sprl", displayName: "Katanga Mining SPRL",
      normalizedDomain: "katanga-mining.example", website: "https://katanga-mining.example",
      countryCode: "CD", industry: "Copper and cobalt mining",
      description: "Industrial mining operation purchasing heavy machinery and conveyors",
      buyerType: "manufacturer", buyingSignal: "equipment tender",
    });

    await repo.upsertBrandCompany({
      brandId: machinery, companyId: company.id, status: "approved",
      fitScore: 92, confidence: 0.9, scoreExplanation: null, flags: [], notes: null,
    });
    await repo.upsertBrandCompany({
      brandId: household, companyId: company.id, status: "new",
      fitScore: 15, confidence: 0.4, scoreExplanation: null, flags: [], notes: null,
    });

    const asMachinery = await repo.getBrandCompany(machinery, company.id);
    const asHousehold = await repo.getBrandCompany(household, company.id);
    expect(asMachinery?.fitScore).toBe(92);
    expect(asHousehold?.fitScore).toBe(15);
    expect(asMachinery?.status).not.toBe(asHousehold?.status);

    // Updating one business link must not leak into the other.
    await repo.upsertBrandCompany({
      brandId: machinery, companyId: company.id, status: "rejected",
      fitScore: 10, confidence: 0.2, scoreExplanation: null, flags: [], notes: null,
    });
    expect((await repo.getBrandCompany(household, company.id))?.fitScore).toBe(15);
  });

  it("scores the same company differently under different business targets", async () => {
    const machinery = await repo.getBrand("soley-b2b");
    const company = {
      displayName: "Katanga Mining SPRL", countryCode: "CD",
      industry: "Copper and cobalt mining",
      description: "Industrial mining operation purchasing heavy machinery",
      buyerType: "manufacturer", buyingSignal: "equipment tender",
    };
    const forMachinery = computeFitScore({
      company,
      brand: {
        targetConfig: {
          ...emptyTarget,
          industries: ["mining", "heavy machinery"],
          industryKeywords: ["mining", "machinery", "conveyors"],
          buyerKeywords: ["equipment", "procurement"],
          signalKeywords: ["tender"],
        },
        scoringConfig: { weights },
      },
    });
    const forHousehold = computeFitScore({
      company,
      brand: {
        targetConfig: {
          ...emptyTarget,
          industries: ["household goods", "storage"],
          industryKeywords: ["storage", "household"],
          buyerKeywords: ["retail"],
          signalKeywords: ["promotion"],
        },
        scoringConfig: { weights },
      },
    });
    expect(forMachinery.total).toBeGreaterThan(forHousehold.total);
    expect(forMachinery.total).toBeGreaterThan(50);
    expect(forHousehold.total).toBeLessThan(50);
  });
});
