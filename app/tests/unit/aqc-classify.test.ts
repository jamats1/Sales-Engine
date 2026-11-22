import { describe, expect, it } from "vitest";
import { classifyCompany, classifyContact } from "@/server/aqc/classify";
import type { CompanyDetail, CompanyProductMatchItem, ContactListItem, NewQualityValidation } from "@/server/db/types";

function detail(over: Partial<CompanyDetail> = {}): CompanyDetail {
  return {
    id: "c1", canonicalName: "acme", displayName: "Acme Labs", normalizedDomain: "acmelabs.co.za",
    website: "https://acmelabs.co.za", countryCode: "ZA", industry: "Laboratory equipment",
    description: "Distributor of lab equipment", buyerType: "technical distributor", buyingSignal: null,
    createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
    brand: {
      brandId: "b1", companyId: "c1", status: "new", fitScore: 70, confidence: 80,
      scoreExplanation: null, flags: [], notes: null, updatedAt: "2026-01-01T00:00:00Z",
    },
    evidence: [{ id: "e1", companyId: "c1", sourceId: "s1", claimType: "description", claimText: "x", excerpt: null, observedAt: "2026-01-01T00:00:00Z", confidence: 80, sourceUrl: null, sourceProvider: null }],
    history: [],
    ...over,
  } as CompanyDetail;
}

function validation(over: Partial<NewQualityValidation> = {}): NewQualityValidation {
  return {
    brandId: "b1", entityType: "company", entityId: "c1", validationVersion: "aqc-1.0.0",
    checksPerformed: [], confidenceScore: 90, detectedIssues: [], proposedCorrections: [],
    evidenceRefs: [], recommendedDisposition: "accept",
    ...over,
  };
}

function match(over: Partial<CompanyProductMatchItem> = {}): CompanyProductMatchItem {
  return {
    id: "m1", brandId: "b1", companyId: "c1", productId: "p1", classification: "strong_fit",
    matchScore: 80, reasoning: "matched", recommendedApproach: null, computedAt: "2026-01-01T00:00:00Z",
    productCategory: "Standard & Lifting Laboratory Reactors", productCatalogName: "Htlab", productSourceUrl: null,
    ...over,
  };
}

describe("classifyCompany", () => {
  it("rejects a freemail/placeholder domain as invalid_or_non_operating", () => {
    const r = classifyCompany(
      detail({ website: "https://gmail.com", normalizedDomain: "gmail.com" }),
      validation({ recommendedDisposition: "reject", detectedIssues: ['"x" is a freemail/placeholder domain (gmail.com), not a real company.'] }),
      [], null,
    );
    expect(r.classification).toBe("invalid_or_non_operating");
    expect(r.newStatus).toBe("rejected");
    expect(r.isException).toBe(false);
  });

  it("resolves a clear exact-domain duplicate automatically", () => {
    const r = classifyCompany(detail(), validation(), [], "survivor-id");
    expect(r.classification).toBe("duplicate");
    expect(r.newStatus).toBe("rejected");
    expect(r.addFlag).toContain("survivor-id");
  });

  it("keeps genuinely conflicting evidence (country mismatch + unreachable site) as a human exception", () => {
    const r = classifyCompany(
      detail(),
      validation({ proposedCorrections: [{ field: "countryCode", currentValue: "RW", proposedValue: "MW", reason: "ccTLD" }], detectedIssues: ["Website was unreachable when last checked."] }),
      [], null,
    );
    expect(r.isException).toBe(true);
    expect(r.newStatus).toBe("needs_review");
  });

  it("qualifies a distributor only when a STRONG product match exists", () => {
    const r = classifyCompany(detail({ buyerType: "technical distributor" }), validation(), [match({ classification: "strong_fit" })], null);
    expect(r.classification).toBe("qualified_distributor_prospect");
    expect(r.newStatus).toBe("approved");
  });

  it("classifies a non-distributor, non-institutional strong match as end-user", () => {
    const r = classifyCompany(detail({ buyerType: "manufacturer", industry: "Mining" }), validation(), [match({ classification: "strong_fit" })], null);
    expect(r.classification).toBe("qualified_end_user_prospect");
  });

  it("classifies a university-like strong match as institutional", () => {
    const r = classifyCompany(detail({ buyerType: "research institute", industry: "higher education" }), validation(), [match({ classification: "strong_fit" })], null);
    expect(r.classification).toBe("qualified_institutional_prospect");
  });

  it("never auto-qualifies from a weak/possible match alone — needs more research instead", () => {
    const r = classifyCompany(detail({ buyerType: "manufacturer", industry: "Cement" }), validation(), [match({ classification: "possible_fit" })], null);
    expect(r.classification).toBe("potential_prospect_needs_research");
    expect(r.newStatus).toBe("needs_review");
  });

  it("rejects a well-documented company with zero product relevance as irrelevant, not qualified", () => {
    const r = classifyCompany(
      detail({ buyerType: "manufacturer", industry: "Cement" }),
      validation({ confidenceScore: 95 }),
      [match({ classification: "no_fit" })],
      null,
    );
    expect(r.classification).toBe("irrelevant_company");
    expect(r.newStatus).toBe("rejected");
  });

  it("never silently overrides an earlier process's buyer_relevance_gate flag, even with a strong product match", () => {
    const base = detail({ buyerType: "technical distributor" });
    const gated = { ...base, brand: { ...base.brand, flags: ["buyer_relevance_gate"] } };
    const r = classifyCompany(gated, validation(), [match({ classification: "strong_fit" })], null);
    expect(r.classification).not.toMatch(/^qualified_/);
    expect(r.isException).toBe(true);
  });

  it("does not classify a large industrial company as a buyer from industry proximity alone (no product-match evidence at all)", () => {
    const r = classifyCompany(
      detail({ buyerType: "manufacturer", industry: "Steel & cement" }),
      validation({ confidenceScore: 95 }),
      [], // no product matches computed/available
      null,
    );
    expect(r.classification).not.toMatch(/^qualified_/);
  });
});

function contact(over: Partial<ContactListItem> = {}): ContactListItem {
  return {
    id: "ct1", brandId: "b1", companyId: "c1", fullName: "Info", role: null, department: null,
    profileUrl: null, email: "info@acmelabs.co.za", emailStatus: "found", emailSourceId: null,
    verificationProvider: null, verifiedAt: null, influence: null, confidence: null, sourceId: "s1",
    reviewStatus: "pending", phone: null, discoveredBy: "team_page", flags: [],
    publishedTitle: null, authoritySourceId: null, authorityClassifiedAt: null,
    companyName: "Acme Labs",
    ...over,
  } as ContactListItem;
}

describe("classifyContact", () => {
  it("rejects a known placeholder/fake address automatically", () => {
    const r = classifyContact(contact({ email: "musa@company.com" }), false);
    expect(r.newReviewStatus).toBe("rejected");
  });

  it("approves a generic role inbox only as a fallback — never a named decision-maker", () => {
    const r = classifyContact(contact({ email: "sales@acmelabs.co.za" }), false);
    expect(r.newReviewStatus).toBe("approved");
    expect(r.addFlag).toBe("aqc_role_inbox_fallback");
  });

  it("approves a confirmed named decision-maker with real evidence", () => {
    const r = classifyContact(contact({ fullName: "Jane Doe", email: "jane@acmelabs.co.za", publishedTitle: "Procurement Manager", authoritySourceId: "src1" }), false);
    expect(r.newReviewStatus).toBe("approved");
    expect(r.addFlag).toBe("aqc_confirmed_decision_maker");
  });

  it("rejects an exact duplicate of an already-approved email", () => {
    const r = classifyContact(contact({ email: "info@acmelabs.co.za" }), true);
    expect(r.newReviewStatus).toBe("rejected");
    expect(r.addFlag).toBe("aqc_duplicate_email");
  });

  it("leaves a contact with no email at all untouched (nothing to act on)", () => {
    const r = classifyContact(contact({ email: null }), false);
    expect(r.newReviewStatus).toBe("pending");
  });

  it("detects a scraped email-local-part masquerading as a person's name (Phase 8.3 regression)", () => {
    const r = classifyContact(contact({ fullName: "Wirsamdb", email: "wirsamdb@wirsam.com" }), false);
    expect(r.newReviewStatus).toBe("approved");
    expect(r.addFlag).toBe("aqc_name_is_email_artifact");
  });

  it("does not flag a real short name that happens to differ from its email local-part", () => {
    const r = classifyContact(contact({ fullName: "Lerato Matlosa", email: "lerato.matlosa@sibanyestillwater.com" }), false);
    expect(r.addFlag).toBe("aqc_unconfirmed_named_contact");
  });
});
