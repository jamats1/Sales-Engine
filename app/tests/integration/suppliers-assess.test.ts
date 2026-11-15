/**
 * Assessment service integration tests (in-memory SQLite, Phase F Block 2):
 *  - both brands assessed independently (both / one / neither relevance)
 *  - relevance + application rows persisted correctly
 *  - human review decisions preserved across recalculations
 *  - assessAll batch path
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { assessRegistrationOpportunity, assessAllRegistrationOpportunities } from "@/server/suppliers/assess";
import type { Brand, NewSupplierRegistrationOpportunity } from "@/server/db/types";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";

let repo: SqliteRepository;
let soley: Brand;
let huanda: Brand;
let verifiedSourceId: string;

const OPP = (over: Partial<NewSupplierRegistrationOpportunity>): NewSupplierRegistrationOpportunity => ({
  countryCode: "ZW", region: "africa", jurisdiction: "national",
  institution: "Assess Authority", portalName: "Assess Portal",
  registrationUrl: "https://assess.example/", instructionsUrl: null,
  supplierCategory: "", commodityCodes: [],
  eligibilityClass: "international_accepted",
  acceptedSupplierCountries: null,
  localIncorporationRequired: null, localRepresentativeRequired: null,
  localTaxRegistrationRequired: null, internationalBankAccepted: null, localLanguageRequired: null,
  requiredCertifications: [],
  registrationFeeAmount: null, registrationFeeCurrency: null,
  registrationDuration: null, renewalNotes: null,
  registrationModel: "open", opensAt: null, closesAt: null,
  sourceId: null, verificationStatus: "needs_verification", lastCheckedAt: "2026-11-09T00:00:00Z",
  ...over,
});

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  const ids = await seedBrands(repo);
  soley = (await repo.getBrand(ids.soleyId))!;
  huanda = (await repo.getBrand(ids.huandaId))!;
  const src = await repo.insertSource({
    provider: "manual", sourceUrl: "https://assess.example/official-terms",
    title: "Official registration terms", sourceType: "supplier_portal",
    usageRights: null, jobId: null,
  });
  verifiedSourceId = src.id;
});

afterAll(() => repo.close());

describe("assessRegistrationOpportunity", () => {
  it("assesses both brands independently: one relevant, one not", async () => {
    const { opportunity } = await repo.upsertRegistrationOpportunity(OPP({
      institution: "Cement Board", supplierCategory: "cement and construction materials",
      countryCode: "ZA",
      // fully verified evidence → the only path to an ELIGIBLE verdict
      sourceId: verifiedSourceId, verificationStatus: "verified",
    }));
    const summary = await assessRegistrationOpportunity(repo, opportunity);
    expect(summary.results).toHaveLength(2);

    const s = summary.results.find((r) => r.brandSlug === "soley-b2b")!;
    const h = summary.results.find((r) => r.brandSlug === "huanda-shop")!;
    expect(s.match.relevance).toBe("high");
    expect(s.eligibility?.status).toBe("eligible"); // verified accepted + nothing outstanding
    expect(s.application).not.toBeNull();
    expect(s.application!.eligibilityStatus).toBe("eligible");
    expect(h.match.relevance).toBeNull();
    expect(h.eligibility).toBeNull();
    expect(h.application).toBeNull(); // no application for irrelevant brand
    // but a relevance row exists for BOTH brands (explicit "not relevant")
    expect(h.relevanceRecord.relevance).toBeNull();
    expect(h.relevanceRecord.brandId).toBe(huanda.id);
  });

  it("unverified acceptance claims never yield ELIGIBLE (engine gate, not just DB CHECK)", async () => {
    const { opportunity } = await repo.upsertRegistrationOpportunity(OPP({
      institution: "Unverified Acceptance Authority", supplierCategory: "industrial machinery",
      countryCode: "DE", region: "europe",
      // international_accepted but needs_verification + no source → capped
    }));
    const summary = await assessRegistrationOpportunity(repo, opportunity);
    const s = summary.results.find((r) => r.brandSlug === "soley-b2b")!;
    expect(s.match.relevance).toBe("high");
    expect(s.eligibility?.status).toBe("potentially_eligible");
    expect(s.eligibility?.explanation).not.toMatch(/verified against an official source/i);
    expect(s.application!.eligibilityStatus).toBe("potentially_eligible");
  });

  it("records relevance for both brands when categories overlap", async () => {
    const { opportunity } = await repo.upsertRegistrationOpportunity(OPP({
      institution: "Shelving Depot Registry", supplierCategory: "shelving, scaffolding and storage systems",
      countryCode: "BW",
    }));
    const summary = await assessRegistrationOpportunity(repo, opportunity);
    const s = summary.results.find((r) => r.brandSlug === "soley-b2b")!;
    const h = summary.results.find((r) => r.brandSlug === "huanda-shop")!;
    expect(s.match.relevance).toBe("high");
    expect(h.match.relevance).toBe("high");
    expect(s.application).not.toBeNull();
    expect(h.application).not.toBeNull();
  });

  it("ineligible flows through: local incorporation mandatory, no entity", async () => {
    const { opportunity } = await repo.upsertRegistrationOpportunity(OPP({
      institution: "Incorporation Authority", supplierCategory: "industrial machinery",
      eligibilityClass: "local_incorporation_mandatory", countryCode: "NG",
    }));
    const summary = await assessRegistrationOpportunity(repo, opportunity);
    const s = summary.results.find((r) => r.brandSlug === "soley-b2b")!;
    expect(s.eligibility?.status).toBe("ineligible");
    expect(s.application!.eligibilityStatus).toBe("ineligible");
    expect(s.application!.blockingRequirements[0]).toMatch(/local incorporation/i);
    expect(s.application!.nextAction).toMatch(/do not pursue/i);
  });

  it("mandatory requirements produce potentially_eligible with missing items", async () => {
    const { opportunity } = await repo.upsertRegistrationOpportunity(OPP({
      institution: "Document Authority", supplierCategory: "office furniture",
      countryCode: "GB", region: "europe",
    }));
    await repo.upsertRegistrationRequirement({
      opportunityId: opportunity.id, requirementType: "financial",
      name: "Audited financial statements", mandatory: true, appliesTo: [], notes: null,
    });
    await repo.upsertRegistrationRequirement({
      opportunityId: opportunity.id, requirementType: "document",
      name: "Marketing brochure", mandatory: false, appliesTo: [], notes: null,
    });
    const summary = await assessRegistrationOpportunity(repo, opportunity);
    const h = summary.results.find((r) => r.brandSlug === "huanda-shop")!;
    expect(h.eligibility?.status).toBe("potentially_eligible");
    expect(h.application!.missingRequirements).toContain("Audited financial statements");
    expect(h.application!.missingRequirements).not.toContain("Marketing brochure");
  });

  it("preserves human decisions across recalculations", async () => {
    const { opportunity } = await repo.upsertRegistrationOpportunity(OPP({
      institution: "Preservation Authority", supplierCategory: "solar equipment and inverters",
      countryCode: "KE",
      sourceId: verifiedSourceId, verificationStatus: "verified",
    }));
    const first = await assessRegistrationOpportunity(repo, opportunity);
    const s1 = first.results.find((r) => r.brandSlug === "soley-b2b")!;

    // Human review: accept Soley relevance, advance the application
    await repo.setRegistrationRelevanceStatus(soley.id, s1.relevanceRecord.id, "accepted");
    await repo.setApplicationStatus(soley.id, s1.application!.id, "preparing");

    // Human review: dismiss Huanda relevance
    const h1 = first.results.find((r) => r.brandSlug === "huanda-shop")!;
    await repo.setRegistrationRelevanceStatus(huanda.id, h1.relevanceRecord.id, "dismissed");

    // Recalculate (e.g. discovery rerun) — decisions must survive
    const second = await assessRegistrationOpportunity(repo, opportunity);
    const s2 = second.results.find((r) => r.brandSlug === "soley-b2b")!;
    const h2 = second.results.find((r) => r.brandSlug === "huanda-shop")!;
    expect(s2.relevanceRecord.status).toBe("accepted");
    expect(s2.application!.status).toBe("preparing");
    expect(s2.application!.humanDecisionAt).toBeTruthy();
    expect(h2.relevanceRecord.status).toBe("dismissed");
    // eligibility data still refreshes on the preserved application
    expect(s2.application!.eligibilityStatus).toBe("eligible");
  });
});

describe("assessAllRegistrationOpportunities", () => {
  it("assesses every stored opportunity without losing prior rows", async () => {
    const before = await repo.listRegistrationOpportunities({ limit: 500 });
    const { assessed, summaries } = await assessAllRegistrationOpportunities(repo);
    expect(assessed).toBe(before.total);
    expect(summaries.every((s) => s.results.length === 2)).toBe(true);
    // idempotent second run: no duplicate relevance rows. Not every stored
    // opportunity is actually relevant to Soley - a genuine non-match keeps
    // relevance = null and is correctly excluded from Soley's own listing
    // (Phase 4N), so compare Soley's own real-match count against itself,
    // not against the unfiltered total across all opportunities/brands.
    const soleyCountBefore = (await repo.listRegistrationOpportunities({ brandId: soley.id, limit: 500 })).total;
    await assessAllRegistrationOpportunities(repo);
    const soleyCountAfter = (await repo.listRegistrationOpportunities({ brandId: soley.id, limit: 500 })).total;
    expect(soleyCountAfter).toBe(soleyCountBefore);
  });
});
