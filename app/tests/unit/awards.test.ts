/**
 * Stage 3a unit tests: award identity tiers, lot keys, buyer-authority
 * classifier — pure functions, deterministic.
 */
import { describe, expect, it } from "vitest";
import { awardIdentityKey, awardLotKey, requirementIdentityKey } from "@/server/awards/identity";
import { classifyBuyerAuthority, isGenericMailbox, isGenericName } from "@/server/awards/authority";

describe("award identity: three tiers", () => {
  const base = { institution: "City of Cape Town", tenderId: "t-1", title: "Supply of Pumps", publishedAt: "2026-10-01" };

  it("tier 1: portal award id wins over everything", () => {
    const k = awardIdentityKey({ ...base, portalAwardId: "AWD-123", noticeRef: "REF-9" });
    expect(k).toBe("p:awd-123");
  });

  it("tier 2: notice ref + institution when no portal id", () => {
    const k = awardIdentityKey({ ...base, noticeRef: " SCM/2026/45 " });
    expect(k).toBe("r:scm/2026/45|city of cape town");
  });

  it("tier 3: deterministic fallback hash; same notice → same key across sources", () => {
    const k1 = awardIdentityKey(base);
    const k2 = awardIdentityKey({ ...base }); // re-ingested, maybe via a different source row
    expect(k1).toBe(k2);
    expect(k1.startsWith("f:")).toBe(true);
    // distinct notices → distinct keys
    expect(awardIdentityKey({ ...base, publishedAt: "2026-10-02" })).not.toBe(k1);
    expect(awardIdentityKey({ ...base, title: "Supply of Valves" })).not.toBe(k1);
    expect(awardIdentityKey({ ...base, tenderId: "t-2" })).not.toBe(k1);
  });

  it("whitespace/case variants of the same notice collapse", () => {
    const k1 = awardIdentityKey({ ...base, noticeRef: "REF/1" });
    const k2 = awardIdentityKey({ ...base, noticeRef: " ref/1  " });
    expect(k1).toBe(k2);
  });
});

describe("award lot keys: distinct lots never collapse", () => {
  it("same winner, different lot numbers → different keys", () => {
    const l1 = awardLotKey({ lotNumber: "1", winnerNameRaw: "Acme Construction" });
    const l2 = awardLotKey({ lotNumber: "2", winnerNameRaw: "Acme Construction" });
    expect(l1).not.toBe(l2);
  });

  it("same lot re-ingested → same key; different winners → different keys", () => {
    const a = awardLotKey({ lotNumber: null, winnerNameRaw: "  ACME   Construction " });
    const b = awardLotKey({ lotNumber: null, winnerNameRaw: "acme construction" });
    expect(a).toBe(b);
    const c = awardLotKey({ lotNumber: null, winnerNameRaw: "Other Builders" });
    expect(c).not.toBe(a);
  });

  it("same winner, NO lot numbers, different titles/scopes → distinct keys (never collapse)", () => {
    const a = awardLotKey({ lotNumber: null, winnerNameRaw: "Acme Construction", title: "Borehole pumps" });
    const b = awardLotKey({ lotNumber: null, winnerNameRaw: "Acme Construction", title: "Centrifugal pumps" });
    const c = awardLotKey({ lotNumber: null, winnerNameRaw: "Acme Construction", scope: "Limpopo region" });
    expect(new Set([a, b, c]).size).toBe(3);
  });

  it("unnumbered lot re-ingested with identical title/scope → same key (dedupes)", () => {
    const a = awardLotKey({ lotNumber: null, winnerNameRaw: "Acme Construction", title: "Borehole pumps", scope: "Supply only" });
    const b = awardLotKey({ lotNumber: null, winnerNameRaw: " Acme  Construction ", title: " borehole  pumps ", scope: "Supply only" });
    expect(a).toBe(b);
  });

  it("EDGE CASE: same winner, no lot number, no title, no scope → identical keys (documented limitation)", () => {
    // No distinguishing information exists — keys MUST be equal so the lots
    // dedupe rather than duplicate. We never invent identity.
    const a = awardLotKey({ lotNumber: null, winnerNameRaw: "Acme Construction" });
    const b = awardLotKey({ lotNumber: null, winnerNameRaw: "acme construction" });
    expect(a).toBe(b);
  });
});

describe("requirement identity", () => {
  it("dedupes identical requirements, distinguishes by buyer/category/lot", () => {
    const a = requirementIdentityKey({ buyerCompanyId: "c1", categorySlug: "solar-electrical", description: "  500kVA  Transformer " });
    expect(requirementIdentityKey({ buyerCompanyId: "c1", categorySlug: "solar-electrical", description: "500kva transformer" })).toBe(a);
    expect(requirementIdentityKey({ buyerCompanyId: "c2", categorySlug: "solar-electrical", description: "500kVA Transformer" })).not.toBe(a);
    expect(requirementIdentityKey({ buyerCompanyId: "c1", categorySlug: "solar-electrical", description: "500kVA Transformer", awardLotId: "l1" })).not.toBe(a);
  });
});

describe("buyer-authority classifier", () => {
  it("decision-maker titles classify as decision_maker with evidence reason", () => {
    for (const title of ["Procurement Manager", "Head of Supply Chain", "Senior Buyer", "Contracts Director", "Purchasing Officer"]) {
      const r = classifyBuyerAuthority({ fullName: "Jane Dube", publishedTitle: title })!;
      expect(r.authorityClass, title).toBe("decision_maker");
      expect(r.reason).toContain(title);
    }
  });

  it("influencer and gatekeeper titles classify correctly", () => {
    expect(classifyBuyerAuthority({ fullName: "Tom", publishedTitle: "Project Engineer" })!.authorityClass).toBe("influencer");
    expect(classifyBuyerAuthority({ fullName: "Sue", publishedTitle: "Quantity Surveyor" })!.authorityClass).toBe("influencer");
    expect(classifyBuyerAuthority({ fullName: "Ann", publishedTitle: "Administrative Assistant" })!.authorityClass).toBe("gatekeeper");
    expect(classifyBuyerAuthority({ fullName: "Ben", publishedTitle: "Office Coordinator" })!.authorityClass).toBe("gatekeeper");
  });

  it("RULE: a generic inbox NEVER gets decision_maker — even with a title present", () => {
    const r = classifyBuyerAuthority({
      fullName: "Info", email: "info@acme.co.za", publishedTitle: "Procurement Manager",
    })!;
    expect(r.authorityClass).toBe("generic");
    expect(r.confidence).toBe("high");
  });

  it("generic mailboxes and placeholder names are detected", () => {
    for (const e of ["info@x.com", "sales@x.com", "procurement@x.com", "tenders@x.com", "admin@x.com"]) {
      expect(isGenericMailbox(e), e).toBe(true);
    }
    expect(isGenericMailbox("j.dube@x.com")).toBe(false);
    for (const n of ["Info", "Sales", "N/A", "Unknown", ""]) {
      expect(isGenericName(n), n).toBe(true);
    }
    expect(isGenericName("Jane Dube")).toBe(false);
  });

  it("named contact without a published title → no classification (never guessed)", () => {
    expect(classifyBuyerAuthority({ fullName: "Jane Dube" })).toBeNull();
    expect(classifyBuyerAuthority({ fullName: "Jane Dube", email: "j.dube@x.com" })).toBeNull();
  });

  it("non-purchasing titles classify generic with low confidence", () => {
    const r = classifyBuyerAuthority({ fullName: "Jane Dube", publishedTitle: "Marketing Specialist" })!;
    expect(r.authorityClass).toBe("generic");
    expect(r.confidence).toBe("low");
  });
});
