/**
 * Eligibility engine unit tests (Phase F Block 2) — every mandated rule:
 * local incorporation blockers, representative/tax requirements, mandatory
 * vs optional documents, unknown eligibility, closed registrations, missing
 * certifications, evidence + explanation on every classification.
 */
import { describe, expect, it } from "vitest";
import { assessEligibility, type EligibilityInput } from "@/server/suppliers/eligibility";
import { getCountryEntry } from "@/server/suppliers/country-registry";
import { SOLEY_REGISTRATION_PROFILE, HUANDA_REGISTRATION_PROFILE } from "@/server/suppliers/brand-profiles";
import type {
  SupplierRegistrationOpportunity,
  SupplierRegistrationRequirement,
} from "@/server/db/types";

const OPP_BASE: SupplierRegistrationOpportunity = {
  id: "opp-1", countryCode: "ZW", region: "africa", jurisdiction: "national",
  institution: "Test Authority", portalName: "Test Portal",
  registrationUrl: "https://example.test/", instructionsUrl: null,
  supplierCategory: "construction materials", commodityCodes: [],
  eligibilityClass: "international_accepted",
  acceptedSupplierCountries: null,
  localIncorporationRequired: null, localRepresentativeRequired: null,
  localTaxRegistrationRequired: null, internationalBankAccepted: null, localLanguageRequired: null,
  requiredCertifications: [],
  registrationFeeAmount: null, registrationFeeCurrency: null,
  registrationDuration: null, renewalNotes: null,
  registrationModel: "open", opensAt: null, closesAt: null,
  sourceId: "src-1", verificationStatus: "verified", lastCheckedAt: "2026-11-09T00:00:00Z",
  createdAt: "", updatedAt: "",
};

const req = (name: string, mandatory: boolean, type: SupplierRegistrationRequirement["requirementType"] = "document"): SupplierRegistrationRequirement => ({
  id: `req-${name}`, opportunityId: "opp-1", requirementType: type, name, mandatory,
  appliesTo: [], notes: null, createdAt: "",
});

const input = (over: Partial<EligibilityInput> = {}, oppOver: Partial<SupplierRegistrationOpportunity> = {}): EligibilityInput => ({
  opportunity: { ...OPP_BASE, ...oppOver },
  requirements: [],
  country: getCountryEntry(oppOver.countryCode ?? "ZW")!,
  brand: { ...SOLEY_REGISTRATION_PROFILE, entityCountries: [] },
  ...over,
});

describe("eligibility: closed / unavailable registration → unknown", () => {
  it.each(["closed", "unavailable"] as const)("model=%s", (model) => {
    const r = assessEligibility(input({}, { registrationModel: model }));
    expect(r.status).toBe("unknown");
    expect(r.explanation).toMatch(new RegExp(model));
    expect(r.evidence.some((e) => e.fact === "registration_model")).toBe(true);
    expect(r.nextAction).toBeTruthy();
  });
});

describe("eligibility: local incorporation blocker", () => {
  it("mandatory incorporation + no local entity → ineligible", () => {
    const r = assessEligibility(input({}, { eligibilityClass: "local_incorporation_mandatory" }));
    expect(r.status).toBe("ineligible");
    expect(r.blockingRequirements[0]).toMatch(/local incorporation/i);
    expect(r.evidence.some((e) => e.fact === "entity_countries")).toBe(true);
  });

  it("same blocker via the boolean fact (opportunity-level)", () => {
    const r = assessEligibility(input({}, { localIncorporationRequired: true }));
    expect(r.status).toBe("ineligible");
  });

  it("qualifying local entity lifts the blocker", () => {
    const r = assessEligibility(
      input({ brand: { ...SOLEY_REGISTRATION_PROFILE, entityCountries: ["ZW"] } },
        { eligibilityClass: "local_incorporation_mandatory" }),
    );
    expect(r.status).not.toBe("ineligible");
    expect(r.evidence.some((e) => e.detail.includes("incorporation requirement met"))).toBe(true);
  });

  it("multilateral opportunities are not subject to local incorporation", () => {
    const r = assessEligibility(input(
      { country: getCountryEntry("XX")! },
      { countryCode: "XX", eligibilityClass: "local_incorporation_mandatory", localIncorporationRequired: true },
    ));
    expect(r.status).not.toBe("ineligible");
  });
});

describe("eligibility: unknown foreign-supplier eligibility never produces eligible", () => {
  it("unknown class + unverified → unknown", () => {
    const r = assessEligibility(input({}, { eligibilityClass: "unknown", verificationStatus: "needs_verification", sourceId: null }));
    expect(r.status).toBe("unknown");
    expect(r.explanation).toMatch(/unknown/i);
  });

  it("unknown class + verified source → potentially_eligible at best", () => {
    const r = assessEligibility(input({}, { eligibilityClass: "unknown", verificationStatus: "verified" }));
    expect(r.status).toBe("potentially_eligible");
  });

  it("unknown class + everything else perfect → still not eligible", () => {
    const r = assessEligibility(input(
      { requirements: [req("Company profile", true)], satisfiedRequirements: ["Company profile"] },
      { eligibilityClass: "unknown", verificationStatus: "verified" },
    ));
    expect(r.status).not.toBe("eligible");
  });
});

describe("eligibility: mandatory vs optional requirements and certifications", () => {
  it("any mandatory unverified requirement → potentially_eligible", () => {
    const r = assessEligibility(input({ requirements: [req("Audited financials", true), req("Brochure", false)] }));
    expect(r.status).toBe("potentially_eligible");
    expect(r.missingRequirements).toContain("Audited financials");
    expect(r.missingRequirements).not.toContain("Brochure");
  });

  it("satisfied mandatory requirements allow full eligibility", () => {
    const r = assessEligibility(input({
      requirements: [req("Audited financials", true)],
      satisfiedRequirements: ["audited financials"], // case-insensitive
    }));
    expect(r.status).toBe("eligible");
  });

  it("missing mandatory certifications block full eligibility", () => {
    const r = assessEligibility(input({}, { requiredCertifications: ["ISO 9001", "SABS mark"] }));
    expect(r.status).toBe("potentially_eligible");
    expect(r.missingRequirements).toEqual(expect.arrayContaining(["ISO 9001", "SABS mark"]));
    expect(r.evidence.filter((e) => e.fact === "required_certification")).toHaveLength(2);
  });

  it("held certifications do not block", () => {
    const r = assessEligibility(input(
      { satisfiedRequirements: ["ISO 9001"] },
      { requiredCertifications: ["ISO 9001"] },
    ));
    expect(r.status).toBe("eligible");
  });
});

describe("eligibility: representative, tax, language, market access", () => {
  it("local representative required + none configured → potentially_eligible with missing item", () => {
    const r = assessEligibility(input({}, { eligibilityClass: "local_representative_mandatory" }));
    expect(r.status).toBe("potentially_eligible");
    expect(r.missingRequirements.some((m) => /representative/i.test(m))).toBe(true);
  });

  it("local tax registration required → potentially_eligible", () => {
    const r = assessEligibility(input({}, { localTaxRegistrationRequired: true }));
    expect(r.status).toBe("potentially_eligible");
    expect(r.missingRequirements.some((m) => /tax registration/i.test(m))).toBe(true);
  });

  it("local language required → potentially_eligible", () => {
    const r = assessEligibility(input({}, { localLanguageRequired: true }));
    expect(r.status).toBe("potentially_eligible");
  });

  it("restricted supplier countries with no entity overlap → ineligible", () => {
    const r = assessEligibility(
      input({ brand: { ...HUANDA_REGISTRATION_PROFILE, entityCountries: ["CN"] } },
        { acceptedSupplierCountries: ["ZW", "ZA"] }),
    );
    expect(r.status).toBe("ineligible");
    expect(r.blockingRequirements[0]).toMatch(/country not accepted/i);
  });

  it("restricted supplier countries with unconfigured entities → capped, not ineligible", () => {
    const r = assessEligibility(input({}, { acceptedSupplierCountries: ["ZW"] }));
    expect(r.status).toBe("potentially_eligible");
  });

  it("entity in an accepted country → market access satisfied", () => {
    const r = assessEligibility(
      input({ brand: { ...SOLEY_REGISTRATION_PROFILE, entityCountries: ["ZA"] } },
        { acceptedSupplierCountries: ["ZA", "ZW"] }),
    );
    expect(r.status).toBe("eligible");
  });
});

describe("eligibility: conditional acceptance and full happy path", () => {
  it("international_conditional → capped at potentially_eligible", () => {
    const r = assessEligibility(input({}, { eligibilityClass: "international_conditional" }));
    expect(r.status).toBe("potentially_eligible");
    expect(r.explanation).toMatch(/conditions/i);
  });

  it("verified international_accepted, nothing outstanding → eligible", () => {
    const r = assessEligibility(input());
    expect(r.status).toBe("eligible");
    expect(r.explanation).toMatch(/verified evidence/i);
    expect(r.missingRequirements).toHaveLength(0);
    expect(r.blockingRequirements).toHaveLength(0);
  });

  it("every classification includes explanation and evidence (never bare verdicts)", () => {
    const cases = [
      input({}, { registrationModel: "closed" }),
      input({}, { eligibilityClass: "local_incorporation_mandatory" }),
      input({}, { eligibilityClass: "unknown", verificationStatus: "needs_verification", sourceId: null }),
      input({ requirements: [req("X", true)] }),
      input(),
    ];
    for (const c of cases) {
      const r = assessEligibility(c);
      expect(r.explanation.length).toBeGreaterThan(10);
      expect(r.evidence.length).toBeGreaterThan(0);
      expect(r.nextAction).toBeTruthy();
    }
  });
});
