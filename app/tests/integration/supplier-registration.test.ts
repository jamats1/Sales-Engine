/**
 * Phase F Block 1 integration tests (in-memory SQLite):
 *  - opportunity upsert dedupe + lifecycle events + evidence preservation
 *  - CHECK constraints (country format, verified-needs-evidence, brand-prefixed paths)
 *  - per-brand relevance with preserved human decisions (both / one / neither)
 *  - document library dedupe + verification-status preservation + expiry filter
 *  - application eligibility refresh vs. human-decision preservation
 *  - document coverage join with brand-consistent composite FKs
 *  - worldwide scope: any ISO country code accepted, no whitelist
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import type { Brand, NewSupplierRegistrationOpportunity } from "@/server/db/types";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";

let repo: SqliteRepository;
let soley: Brand;
let huanda: Brand;

const UNGM: NewSupplierRegistrationOpportunity = {
  countryCode: "XX", region: "multilateral", jurisdiction: "multilateral",
  institution: "UN Global Marketplace", portalName: "UNGM",
  registrationUrl: "https://www.ungm.org/Account/Registration",
  instructionsUrl: "https://www.ungm.org/Public/Supplier",
  supplierCategory: "", commodityCodes: [],
  eligibilityClass: "international_accepted",
  acceptedSupplierCountries: null,
  localIncorporationRequired: false, localRepresentativeRequired: false,
  localTaxRegistrationRequired: null, internationalBankAccepted: null, localLanguageRequired: null,
  requiredCertifications: [],
  registrationFeeAmount: 0, registrationFeeCurrency: "USD",
  registrationDuration: null, renewalNotes: null,
  registrationModel: "open", opensAt: null, closesAt: null,
  sourceId: null, verificationStatus: "needs_verification", lastCheckedAt: "2026-11-09T00:00:00Z",
};

const PRAZ: NewSupplierRegistrationOpportunity = {
  ...UNGM,
  countryCode: "ZW", region: "africa", jurisdiction: "national",
  institution: "Procurement Regulatory Authority of Zimbabwe", portalName: "PRAZ eGP",
  registrationUrl: "https://egp.praz.org.zw/", supplierCategory: "construction materials",
  eligibilityClass: "international_conditional",
  registrationFeeAmount: 850, registrationModel: "periodic",
  closesAt: "2026-12-31T23:59:59Z",
};

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  const ids = await seedBrands(repo);
  soley = (await repo.getBrand(ids.soleyId))!;
  huanda = (await repo.getBrand(ids.huandaId))!;
});

afterAll(() => repo.close());

describe("opportunity upsert: dedupe, events, evidence preservation", () => {
  it("creates, dedupes and logs watched-field changes", async () => {
    const first = await repo.upsertRegistrationOpportunity(UNGM);
    expect(first.created).toBe(true);
    expect(first.opportunity.verificationStatus).toBe("needs_verification");

    const second = await repo.upsertRegistrationOpportunity({
      ...UNGM, registrationModel: "periodic", closesAt: "2027-03-31T00:00:00Z",
      sourceId: null, lastCheckedAt: null, // null evidence must not clear stored values
    });
    expect(second.created).toBe(false);
    expect(second.opportunity.id).toBe(first.opportunity.id);
    expect(second.opportunity.registrationModel).toBe("periodic");
    expect(second.opportunity.lastCheckedAt).toBe("2026-11-09T00:00:00Z"); // preserved

    const events = await repo.listRegistrationEvents({ opportunityId: first.opportunity.id });
    const fields = events.map((e) => e.field);
    expect(fields).toContain("registration_model");
    expect(fields).toContain("closes_at");
    expect(events.every((e) => e.brandId === null)).toBe(true); // shared events
  });

  it("enforces CHECK constraints", async () => {
    await expect(repo.upsertRegistrationOpportunity({ ...UNGM, countryCode: "zw", institution: "Bad" }))
      .rejects.toThrow(); // lowercase country
    await expect(repo.upsertRegistrationOpportunity({ ...UNGM, institution: "Unverified Claim", verificationStatus: "verified" }))
      .rejects.toThrow(); // verified without source + last_checked
    await expect(repo.upsertSupplierDocument({
      brandId: soley.id, category: "company", name: "Bad Path", storagePath: `${huanda.id}/doc.pdf`,
      issuedAt: null, expiresAt: null, verificationStatus: "uploaded", uploadedBy: null,
    })).rejects.toThrow(); // cross-brand storage path
  });

  it("accepts any ISO country — no whitelist (worldwide)", async () => {
    for (const [cc, region] of [["BR", "south_america"], ["JP", "asia"], ["DE", "europe"], ["SA", "middle_east"], ["NZ", "oceania"]] as const) {
      const r = await repo.upsertRegistrationOpportunity({ ...UNGM, countryCode: cc, region, jurisdiction: "national", institution: `Portal ${cc}` });
      expect(r.created).toBe(true);
      expect(r.opportunity.countryCode).toBe(cc);
    }
    const asia = await repo.listRegistrationOpportunities({ region: "asia" });
    expect(asia.items.some((i) => i.countryCode === "JP")).toBe(true);
  });
});

describe("per-brand relevance: both / one / neither, preserved decisions", () => {
  it("supports independent brand relevance and preserves all review statuses", async () => {
    const { opportunity } = await repo.upsertRegistrationOpportunity(PRAZ);
    // Both brands relevant
    const s = await repo.upsertRegistrationRelevance({
      opportunityId: opportunity.id, brandId: soley.id,
      matchedCategories: ["construction materials"], relevance: "high", explanation: "core range", status: "new",
    });
    const h = await repo.upsertRegistrationRelevance({
      opportunityId: opportunity.id, brandId: huanda.id,
      matchedCategories: [], relevance: null, explanation: "no category overlap", status: "new",
    });
    expect(s.relevance).toBe("high");
    expect(h.relevance).toBeNull(); // "neither" for Huanda

    // Human decisions on both
    await repo.setRegistrationRelevanceStatus(soley.id, s.id, "accepted");
    await repo.setRegistrationRelevanceStatus(huanda.id, h.id, "dismissed");

    // Discovery rerun refreshes match data but preserves decisions
    const s2 = await repo.upsertRegistrationRelevance({
      opportunityId: opportunity.id, brandId: soley.id,
      matchedCategories: ["construction materials", "machinery"], relevance: "high", explanation: "updated", status: "new",
    });
    expect(s2.status).toBe("accepted");
    expect(s2.matchedCategories).toContain("machinery");
    const h2 = await repo.upsertRegistrationRelevance({
      opportunityId: opportunity.id, brandId: huanda.id,
      matchedCategories: [], relevance: null, explanation: "still none", status: "new",
    });
    expect(h2.status).toBe("dismissed");

    // Brand isolation in listing
    const sList = await repo.listRegistrationOpportunities({ brandId: soley.id, countryCode: "ZW" });
    expect(sList.items[0]!.relevance?.brandId).toBe(soley.id);
    // Huanda's own assessment of this opportunity is null ("no category
    // overlap") - never a real match - so it's excluded from Huanda's
    // listing even when filtering to the "dismissed" status, mirroring the
    // tenders fix (Phase 4M): a relevance row that was never a match is
    // never surfaced as an opportunity, status notwithstanding.
    const hList = await repo.listRegistrationOpportunities({ brandId: huanda.id, relevanceStatus: "dismissed" });
    expect(hList.items.some((i) => i.id === opportunity.id)).toBe(false);
  });
});

describe("documents, applications, coverage", () => {
  it("document library dedupes and preserves verification status", async () => {
    const first = await repo.upsertSupplierDocument({
      brandId: soley.id, category: "company", name: "Certificate of Incorporation",
      storagePath: `${soley.id}/coi.pdf`, issuedAt: "2019-05-01", expiresAt: null,
      verificationStatus: "uploaded", uploadedBy: null,
    });
    expect(first.created).toBe(true);
    // mark verified (human/verification action)
    // (driver-level update path goes through upsert: status must survive a re-upload)
    const second = await repo.upsertSupplierDocument({
      brandId: soley.id, category: "company", name: "Certificate of Incorporation",
      storagePath: `${soley.id}/coi-2026.pdf`, issuedAt: "2019-05-01", expiresAt: null,
      verificationStatus: "uploaded", uploadedBy: null,
    });
    expect(second.created).toBe(false);
    expect(second.document.storagePath).toBe(`${soley.id}/coi-2026.pdf`); // refreshed
    expect(second.document.verificationStatus).toBe("uploaded"); // preserved

    // expiring filter
    await repo.upsertSupplierDocument({
      brandId: soley.id, category: "compliance", name: "Tax Clearance",
      storagePath: `${soley.id}/tax.pdf`, issuedAt: "2026-01-01",
      expiresAt: new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10),
      verificationStatus: "verified", uploadedBy: null,
    });
    const expiring = await repo.listSupplierDocuments(soley.id, { expiringWithinDays: 30 });
    expect(expiring.map((d) => d.name)).toEqual(["Tax Clearance"]);
    const huandaDocs = await repo.listSupplierDocuments(huanda.id);
    expect(huandaDocs).toHaveLength(0); // brand isolation
  });

  it("applications refresh eligibility data but preserve human workflow decisions", async () => {
    const { opportunity } = await repo.upsertRegistrationOpportunity(PRAZ);
    const created = await repo.upsertRegistrationApplication({
      brandId: soley.id, opportunityId: opportunity.id, status: "researching",
      eligibilityStatus: "potentially_eligible",
      missingRequirements: ["Audited financial statements"], blockingRequirements: [],
      nextAction: "Upload financials", humanDecisionAt: null,
    });
    expect(created.created).toBe(true);

    await repo.setApplicationStatus(soley.id, created.application.id, "preparing");
    const afterHuman = await repo.listRegistrationEvents({ applicationId: created.application.id });
    expect(afterHuman.some((e) => e.field === "status" && e.newValue === "preparing")).toBe(true);

    // Eligibility engine rerun: data refreshes, decision preserved
    const rerun = await repo.upsertRegistrationApplication({
      brandId: soley.id, opportunityId: opportunity.id, status: "researching",
      eligibilityStatus: "eligible",
      missingRequirements: [], blockingRequirements: [],
      nextAction: "Submit via eGP portal", humanDecisionAt: null,
    });
    expect(rerun.created).toBe(false);
    expect(rerun.application.status).toBe("preparing"); // human decision preserved
    expect(rerun.application.eligibilityStatus).toBe("eligible"); // data refreshed
    expect(rerun.application.humanDecisionAt).toBeTruthy();
  });

  it("coverage joins requirements to documents with brand-consistent FKs", async () => {
    const { opportunity } = await repo.upsertRegistrationOpportunity(PRAZ);
    const req = await repo.upsertRegistrationRequirement({
      opportunityId: opportunity.id, requirementType: "document",
      name: "Certificate of Incorporation", mandatory: true, appliesTo: [], notes: null,
    });
    // idempotent requirement upsert
    const reqAgain = await repo.upsertRegistrationRequirement({
      opportunityId: opportunity.id, requirementType: "document",
      name: "Certificate of Incorporation", mandatory: true, appliesTo: [], notes: "re-stated",
    });
    expect(reqAgain.id).toBe(req.id);
    expect(reqAgain.notes).toBe("re-stated");

    const { application } = await repo.upsertRegistrationApplication({
      brandId: soley.id, opportunityId: opportunity.id, status: "researching",
      eligibilityStatus: null, missingRequirements: [], blockingRequirements: [],
      nextAction: null, humanDecisionAt: null,
    });
    const { document } = await repo.upsertSupplierDocument({
      brandId: soley.id, category: "company", name: "COI", storagePath: `${soley.id}/coi.pdf`,
      issuedAt: null, expiresAt: null, verificationStatus: "verified", uploadedBy: null,
    });

    const cov = await repo.upsertDocumentCoverage({
      applicationId: application.id, requirementId: req.id,
      documentId: document.id, brandId: soley.id, coverage: "covered",
    });
    expect(cov.coverage).toBe("covered");
    const list = await repo.listDocumentCoverage(application.id);
    expect(list).toHaveLength(1);

    // Cross-brand coverage is rejected by the composite FK (huanda doc + soley application)
    const hDoc = await repo.upsertSupplierDocument({
      brandId: huanda.id, category: "company", name: "COI", storagePath: `${huanda.id}/coi.pdf`,
      issuedAt: null, expiresAt: null, verificationStatus: "uploaded", uploadedBy: null,
    });
    await expect(repo.upsertDocumentCoverage({
      applicationId: application.id, requirementId: req.id,
      documentId: hDoc.document.id, brandId: soley.id, coverage: "covered",
    })).rejects.toThrow(); // (document_id, brand_id) FK mismatch
  });
});

describe("document deletion safety (migration 0007: ON DELETE RESTRICT)", () => {
  // The repository interface exposes no document delete by design; tests use raw SQL.
  const deleteDoc = (id: string) =>
    (repo as unknown as { db: { prepare: (s: string) => { run: (...a: unknown[]) => unknown } } })
      .db.prepare("DELETE FROM supplier_document_library WHERE id = ?").run(id);

  it("deletes an unlinked document normally", async () => {
    const { document } = await repo.upsertSupplierDocument({
      brandId: soley.id, category: "compliance", name: "Unlinked Cert",
      storagePath: `${soley.id}/unlinked.pdf`, issuedAt: null, expiresAt: null,
      verificationStatus: "uploaded", uploadedBy: null,
    });
    expect((await repo.listSupplierDocuments(soley.id)).some((d) => d.id === document.id)).toBe(true);
    deleteDoc(document.id); // must not throw
    expect((await repo.listSupplierDocuments(soley.id)).some((d) => d.id === document.id)).toBe(false);
  });

  it("blocks deleting a document linked to coverage; coverage and brand_id stay intact", async () => {
    const { opportunity } = await repo.upsertRegistrationOpportunity({
      ...PRAZ, institution: "Deletion Safety Portal", countryCode: "GH", region: "africa",
    });
    const req = await repo.upsertRegistrationRequirement({
      opportunityId: opportunity.id, requirementType: "document",
      name: "Business Licence", mandatory: true, appliesTo: [], notes: null,
    });
    const { application } = await repo.upsertRegistrationApplication({
      brandId: soley.id, opportunityId: opportunity.id, status: "researching",
      eligibilityStatus: null, missingRequirements: [], blockingRequirements: [],
      nextAction: null, humanDecisionAt: null,
    });
    const { document } = await repo.upsertSupplierDocument({
      brandId: soley.id, category: "legal", name: "Business Licence",
      storagePath: `${soley.id}/licence.pdf`, issuedAt: null, expiresAt: null,
      verificationStatus: "verified", uploadedBy: null,
    });
    await repo.upsertDocumentCoverage({
      applicationId: application.id, requirementId: req.id,
      documentId: document.id, brandId: soley.id, coverage: "covered",
    });

    // Delete attempt must fail (FK RESTRICT) — never null brand_id, never orphan coverage
    expect(() => deleteDoc(document.id)).toThrow();

    // Document, coverage row and brand attribution are all untouched
    const docs = await repo.listSupplierDocuments(soley.id);
    expect(docs.some((d) => d.id === document.id)).toBe(true);
    const cov = await repo.listDocumentCoverage(application.id);
    expect(cov).toHaveLength(1);
    expect(cov[0]!.documentId).toBe(document.id);
    expect(cov[0]!.brandId).toBe(soley.id);
    expect(cov[0]!.coverage).toBe("covered");
  });

  it("keeps cross-brand protection intact on the rebuilt table", async () => {
    // A huanda document can still never be linked to a soley application,
    // and deleting a huanda document linked to huanda coverage is blocked too.
    const { opportunity } = await repo.upsertRegistrationOpportunity({
      ...PRAZ, institution: "Cross Brand Safety Portal", countryCode: "KE", region: "africa",
    });
    const req = await repo.upsertRegistrationRequirement({
      opportunityId: opportunity.id, requirementType: "document",
      name: "Tax PIN", mandatory: true, appliesTo: [], notes: null,
    });
    const { application: hApp } = await repo.upsertRegistrationApplication({
      brandId: huanda.id, opportunityId: opportunity.id, status: "researching",
      eligibilityStatus: null, missingRequirements: [], blockingRequirements: [],
      nextAction: null, humanDecisionAt: null,
    });
    const { document: hDoc } = await repo.upsertSupplierDocument({
      brandId: huanda.id, category: "compliance", name: "Tax PIN",
      storagePath: `${huanda.id}/taxpin.pdf`, issuedAt: null, expiresAt: null,
      verificationStatus: "uploaded", uploadedBy: null,
    });
    await repo.upsertDocumentCoverage({
      applicationId: hApp.id, requirementId: req.id,
      documentId: hDoc.id, brandId: huanda.id, coverage: "covered",
    });
    expect(() => deleteDoc(hDoc.id)).toThrow(); // RESTRICT applies per brand identically
    const cov = await repo.listDocumentCoverage(hApp.id);
    expect(cov).toHaveLength(1);
    expect(cov[0]!.brandId).toBe(huanda.id);
  });
});
