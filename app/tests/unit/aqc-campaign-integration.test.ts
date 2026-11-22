import { describe, expect, it } from "vitest";
import { pickCampaignName, pickBestContact } from "@/server/aqc/campaign-integration";
import type { CompanyProductMatchItem, ContactListItem } from "@/server/db/types";

function match(over: Partial<CompanyProductMatchItem> = {}): CompanyProductMatchItem {
  return {
    id: "m1", brandId: "b1", companyId: "c1", productId: "p1", classification: "strong_fit",
    matchScore: 80, reasoning: "matched", recommendedApproach: null, computedAt: "2026-01-01T00:00:00Z",
    productCategory: "Hydrothermal Synthesis Reactors", productCatalogName: "Htlab", productSourceUrl: null,
    ...over,
  };
}

describe("pickCampaignName", () => {
  it("routes a distributor straight to the distributors campaign", () => {
    expect(pickCampaignName("qualified_distributor_prospect", { industry: "anything", buyerType: "distributor", displayName: "X" }, [])).toBe("Campaign — Laboratory equipment distributors");
  });

  it("routes an institutional prospect to universities/research", () => {
    expect(pickCampaignName("qualified_institutional_prospect", { industry: "higher education", buyerType: "research institute", displayName: "X University" }, [])).toBe("Campaign — Universities and research institutions");
  });

  it("routes an end-user with mining signals to mining and material-testing", () => {
    expect(pickCampaignName("qualified_end_user_prospect", { industry: "Platinum mining", buyerType: "manufacturer", displayName: "Impala Platinum" }, [])).toBe("Campaign — Mining and material-testing laboratories");
  });

  it("routes an end-user with metrology signals to metrology and engineering", () => {
    expect(pickCampaignName("qualified_end_user_prospect", { industry: "precision engineering", buyerType: "manufacturer", displayName: "X" }, [])).toBe("Campaign — Metrology and engineering companies");
  });

  it("routes an end-user with a metrology-category strong match even without text hints", () => {
    const r = pickCampaignName("qualified_end_user_prospect", { industry: "manufacturing", buyerType: "manufacturer", displayName: "X" }, [match({ productCategory: "Coordinate & Video Measuring Machines" })]);
    expect(r).toBe("Campaign — Metrology and engineering companies");
  });

  it("falls back any other end-user to industrial testing laboratories", () => {
    expect(pickCampaignName("qualified_end_user_prospect", { industry: "food processing", buyerType: "manufacturer", displayName: "X" }, [])).toBe("Campaign — Industrial testing laboratories");
  });

  it("returns null for a non-qualified classification", () => {
    expect(pickCampaignName("potential_prospect_needs_research", { industry: null, buyerType: null, displayName: "X" }, [])).toBeNull();
  });
});

function contact(over: Partial<ContactListItem> = {}): ContactListItem {
  return {
    id: "ct1", brandId: "b1", companyId: "c1", fullName: "Jane Doe", role: null, department: null,
    profileUrl: null, email: "jane@x.com", emailStatus: "found", emailSourceId: null,
    verificationProvider: null, verifiedAt: null, influence: null, confidence: null, sourceId: "s1",
    reviewStatus: "approved", phone: null, discoveredBy: "team_page", flags: [],
    publishedTitle: null, authoritySourceId: null, authorityClassifiedAt: null,
    companyName: "X",
    ...over,
  } as ContactListItem;
}

describe("pickBestContact", () => {
  it("returns null when nobody is approved", () => {
    expect(pickBestContact([contact({ reviewStatus: "pending" })])).toBeNull();
  });

  it("prefers a confirmed decision-maker over any other approved contact", () => {
    const fallback = contact({ id: "a", flags: ["aqc_role_inbox_fallback"] });
    const confirmed = contact({ id: "b", flags: ["aqc_confirmed_decision_maker"] });
    expect(pickBestContact([fallback, confirmed])?.id).toBe("b");
  });

  it("prefers an unconfirmed named contact over a role-inbox fallback", () => {
    const fallback = contact({ id: "a", flags: ["aqc_role_inbox_fallback"] });
    const unconfirmed = contact({ id: "b", flags: ["aqc_unconfirmed_named_contact"] });
    expect(pickBestContact([fallback, unconfirmed])?.id).toBe("b");
  });

  it("never picks a rejected or non-email contact even if present first", () => {
    const rejected = contact({ id: "a", reviewStatus: "rejected" });
    const approved = contact({ id: "b", email: "sales@x.com", flags: ["aqc_role_inbox_fallback"] });
    expect(pickBestContact([rejected, approved])?.id).toBe("b");
  });
});
