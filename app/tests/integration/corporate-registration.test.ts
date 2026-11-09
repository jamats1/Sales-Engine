/**
 * Stage 3c integration tests (in-memory SQLite):
 *  - migration 0010: 'corporate' jurisdiction accepted; pre-existing rows
 *    preserved through the table rebuild; invalid jurisdictions still rejected
 *  - corporate programmes feed the Phase F assessment (both brands)
 *  - pipeline conversion requires human-ACCEPTED relevance (never automatic);
 *    produces a 'vendor_registration' opportunity + buyer company role
 *  - rerun preserves the human decision and does not duplicate
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import {
  convertProgrammeToPipeline, registerCorporateProgramme,
} from "@/server/suppliers/corporate";
import { PipelineError } from "@/server/pipeline/opportunities";
import type { Brand } from "@/server/db/types";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";

let repo: SqliteRepository;
let soley: Brand;
let huanda: Brand;
let sourceId: string;

function rawDb() {
  return (repo as unknown as { db: { prepare: (s: string) => { run: (...a: unknown[]) => unknown } } }).db;
}

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  const ids = await seedBrands(repo);
  soley = (await repo.getBrand(ids.soleyId))!;
  huanda = (await repo.getBrand(ids.huandaId))!;
  const src = await repo.insertSource({
    provider: "manual", sourceUrl: "https://example.com/corporate-portal",
    title: "Corporate supplier portal", sourceType: "supplier_portal",
    usageRights: null, jobId: null,
  });
  sourceId = src.id;

  // A pre-existing government opportunity (pre-0010 row shape) to prove the
  // rebuild preserves data.
  await repo.upsertRegistrationOpportunity({
    countryCode: "ZA", region: "africa", jurisdiction: "national",
    institution: "Pre-0010 Government Portal", portalName: "eTenders",
    registrationUrl: null, instructionsUrl: null, supplierCategory: "",
    commodityCodes: [], eligibilityClass: "unknown", acceptedSupplierCountries: null,
    localIncorporationRequired: null, localRepresentativeRequired: null,
    localTaxRegistrationRequired: null, internationalBankAccepted: null,
    localLanguageRequired: null, requiredCertifications: [],
    registrationFeeAmount: null, registrationFeeCurrency: null,
    registrationDuration: null, renewalNotes: null,
    registrationModel: "open", opensAt: null, closesAt: null,
    sourceId, verificationStatus: "verified", lastCheckedAt: new Date().toISOString(),
  });
});

afterAll(() => repo.close());

describe("migration 0010: corporate jurisdiction", () => {
  it("pre-existing rows survive the rebuild with data intact", async () => {
    const { items } = await repo.listRegistrationOpportunities({ limit: 50, offset: 0 });
    const pre = items.find((i) => i.institution === "Pre-0010 Government Portal");
    expect(pre).toBeTruthy();
    expect(pre!.jurisdiction).toBe("national");
    expect(pre!.verificationStatus).toBe("verified");
  });

  it("invalid jurisdictions are still rejected", () => {
    expect(() =>
      rawDb().prepare(
        `INSERT INTO supplier_registration_opportunities
          (id, country_code, institution, jurisdiction) VALUES ('bad1', 'ZW', 'Bad', 'galactic')`,
      ).run(),
    ).toThrow();
  });

  it("a verified corporate programme still requires evidence (DB CHECK)", () => {
    expect(() =>
      rawDb().prepare(
        `INSERT INTO supplier_registration_opportunities
          (id, country_code, institution, jurisdiction, verification_status, source_id, last_checked_at)
         VALUES ('bad2', 'ZW', 'Bad Corp', 'corporate', 'verified', NULL, NULL)`,
      ).run(),
    ).toThrow(); // sro_verified_needs_evidence
  });
});

describe("corporate programme registration + assessment", () => {
  it("registers as 'corporate' and feeds the Phase F assessment for both brands", async () => {
    const { opportunity, created, assessment } = await registerCorporateProgramme(repo, {
      institution: "Corporate Mining Group",
      countryCode: "ZA", region: "africa",
      portalName: "CMG Supplier Portal",
      registrationUrl: "https://example.com/cmg/suppliers",
      supplierCategory: "industrial supplies",
      sourceId, lastCheckedAt: new Date().toISOString(),
    });
    expect(created).toBe(true);
    expect(opportunity.jurisdiction).toBe("corporate");
    expect(opportunity.verificationStatus).toBe("verified"); // evidence provided
    expect(assessment.results).toHaveLength(2); // both brands assessed
  });

  it("unverified registration (no evidence) stays needs_verification", async () => {
    const { opportunity } = await registerCorporateProgramme(repo, {
      institution: "Unverified Corp Programme", countryCode: "BW",
    });
    expect(opportunity.verificationStatus).toBe("needs_verification");
  });
});

describe("pipeline conversion (vendor_registration origin)", () => {
  it("refuses conversion before human acceptance; converts after; rerun-safe", async () => {
    const { opportunity } = await registerCorporateProgramme(repo, {
      institution: "Hotel Group Procurement",
      countryCode: "MU", region: "africa",
      supplierCategory: "hospitality supplies",
      sourceId, lastCheckedAt: new Date().toISOString(),
    });

    // Not accepted yet → conversion refused
    await expect(convertProgrammeToPipeline(repo, huanda, opportunity.id))
      .rejects.toThrow(PipelineError);

    // Human accepts Huanda relevance
    const { items } = await repo.listRegistrationOpportunities({ brandId: huanda.id, limit: 500, offset: 0 });
    const row = items.find((i) => i.id === opportunity.id)!;
    expect(row.relevance).toBeTruthy();
    await repo.setRegistrationRelevanceStatus(huanda.id, row.relevance!.id, "accepted");

    const { opportunity: pipe, buyer } = await convertProgrammeToPipeline(repo, huanda, opportunity.id);
    expect(pipe.origin).toBe("vendor_registration");
    expect(pipe.registrationOpportunityId).toBe(opportunity.id);
    expect(pipe.stage).toBe("discovered");
    expect(pipe.estimatedValue).toBeNull();
    const roles = await repo.listCompanyRoles(buyer.id);
    expect(roles.some((r) => r.role === "corporate_procurement")).toBe(true);

    // Assessment rerun preserves the human acceptance and conversion stays unique
    const again = await registerCorporateProgramme(repo, {
      institution: "Hotel Group Procurement",
      countryCode: "MU", region: "africa",
      supplierCategory: "hospitality supplies",
      sourceId, lastCheckedAt: new Date().toISOString(),
    });
    expect(again.created).toBe(false);
    const relAfter = (await repo.listRegistrationOpportunities({ brandId: huanda.id, limit: 500, offset: 0 }))
      .items.find((i) => i.id === opportunity.id)!;
    expect(relAfter.relevance!.status).toBe("accepted"); // human decision preserved

    // Soley never accepted → still refused
    await expect(convertProgrammeToPipeline(repo, soley, opportunity.id))
      .rejects.toThrow(PipelineError);
  });
});
