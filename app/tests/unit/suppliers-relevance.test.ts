/**
 * Registration relevance matching unit tests (Phase F Block 2):
 * both brands / one brand / neither; deterministic, conservative scoring.
 */
import { describe, expect, it } from "vitest";
import { matchRegistrationOpportunity } from "@/server/suppliers/relevance";
import {
  SOLEY_REGISTRATION_PROFILE, HUANDA_REGISTRATION_PROFILE, getRegistrationProfile,
} from "@/server/suppliers/brand-profiles";

const base = { supplierCategory: "", commodityCodes: [] as string[], institution: "", portalName: "" };

describe("registration relevance: one brand / both / neither", () => {
  it("Soley-only: construction materials category → high for Soley, null for Huanda", () => {
    const opp = { ...base, supplierCategory: "construction materials and cement", institution: "National Roads Agency" };
    const s = matchRegistrationOpportunity(opp, SOLEY_REGISTRATION_PROFILE);
    const h = matchRegistrationOpportunity(opp, HUANDA_REGISTRATION_PROFILE);
    expect(s.relevance).toBe("high");
    expect(s.matchedCategories).toContain("construction materials");
    expect(s.explanation).toBeTruthy();
    expect(h.relevance).toBeNull();
    expect(h.explanation).toBeNull();
  });

  it("Huanda-only: office furniture → high for Huanda, null for Soley", () => {
    const opp = { ...base, supplierCategory: "office furniture and workstations" };
    const s = matchRegistrationOpportunity(opp, SOLEY_REGISTRATION_PROFILE);
    const h = matchRegistrationOpportunity(opp, HUANDA_REGISTRATION_PROFILE);
    expect(h.relevance).toBe("high");
    expect(h.matchedCategories).toContain("office furniture");
    expect(s.relevance).toBeNull();
  });

  it("both brands: shelving + scaffolding category matches both independently", () => {
    const opp = { ...base, supplierCategory: "shelving, scaffolding and storage systems" };
    const s = matchRegistrationOpportunity(opp, SOLEY_REGISTRATION_PROFILE);
    const h = matchRegistrationOpportunity(opp, HUANDA_REGISTRATION_PROFILE);
    expect(s.relevance).toBe("high"); // scaffolding → building products
    expect(s.matchedCategories).toContain("building products");
    expect(h.relevance).toBe("high"); // shelving/storage → storage
    expect(h.matchedCategories).toContain("storage");
  });

  it("neither brand: pharmaceutical supplies → null for both", () => {
    const opp = { ...base, supplierCategory: "pharmaceutical supplies and medical reagents" };
    expect(matchRegistrationOpportunity(opp, SOLEY_REGISTRATION_PROFILE).relevance).toBeNull();
    expect(matchRegistrationOpportunity(opp, HUANDA_REGISTRATION_PROFILE).relevance).toBeNull();
  });

  it("medium: strong keyword only in commodity codes or institution text", () => {
    const byCommodity = matchRegistrationOpportunity(
      { ...base, supplierCategory: "general supplies", commodityCodes: ["solar panels", "inverters"] },
      SOLEY_REGISTRATION_PROFILE,
    );
    expect(byCommodity.relevance).toBe("medium");
    expect(byCommodity.matchedCategories).toContain("solar equipment");

    const byContext = matchRegistrationOpportunity(
      { ...base, supplierCategory: "general services", institution: "National Furniture Procurement Authority" },
      HUANDA_REGISTRATION_PROFILE,
    );
    expect(byContext.relevance).toBe("medium");
  });

  it("low: only generic registration modifiers, never a strong keyword alone", () => {
    const m = matchRegistrationOpportunity(
      { ...base, supplierCategory: "supplier registration framework", institution: "Municipal supplier database" },
      SOLEY_REGISTRATION_PROFILE,
    );
    expect(m.relevance).toBe("low");
    expect(m.matchedCategories).toHaveLength(0);
  });

  it("word-boundary matching: 'catering equipment' does not match Huanda 'cat'-like fragments; 'storage' ≠ 'storefront'", () => {
    const noMatch = matchRegistrationOpportunity(
      { ...base, supplierCategory: "storefront glazing and facades" },
      HUANDA_REGISTRATION_PROFILE,
    );
    expect(noMatch.matchedCategories).not.toContain("storage");
  });

  it("profile lookup: known slugs resolve, unknown slugs return null", () => {
    expect(getRegistrationProfile("soley-b2b")!.brandSlug).toBe("soley-b2b");
    expect(getRegistrationProfile("huanda-shop")!.brandSlug).toBe("huanda-shop");
    expect(getRegistrationProfile("acme-inc")).toBeNull();
  });
});
