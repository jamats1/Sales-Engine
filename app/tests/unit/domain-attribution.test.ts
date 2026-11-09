import { describe, expect, it } from "vitest";
import { classifyDomainRelationship, domainCore } from "@/server/contacts/domain-attribution";

describe("domainCore", () => {
  it("handles plain domains and www prefixes", () => {
    expect(domainCore("multotec.com")).toBe("multotec");
    expect(domainCore("www.multotec.com")).toBe("multotec");
  });

  it("handles two-part suffixes common in target markets", () => {
    expect(domainCore("devkigroupke.co.ke")).toBe("devkigroupke");
    expect(domainCore("poundland.co.uk")).toBe("poundland");
    expect(domainCore("elsewedy.com")).toBe("elsewedy");
  });
});

describe("classifyDomainRelationship", () => {
  it("classifies exact matches as same", () => {
    expect(classifyDomainRelationship("acme.com", "acme.com")).toBe("same");
    expect(classifyDomainRelationship("mail.acme.com", "acme.com")).not.toBe("same"); // sub-domain handled below
  });

  it("treats a null company domain as same (no basis to doubt)", () => {
    expect(classifyDomainRelationship("anything.com", null)).toBe("same");
  });

  it("flags hyphenation variants as group candidates", () => {
    // united-scientific.com ↔ unitedscientific.com
    expect(classifyDomainRelationship("unitedscientific.com", "united-scientific.com")).toBe("group_candidate");
  });

  it("flags containment variants as group candidates", () => {
    // elsewedy.com ⊂ elsewedyelectric.com
    expect(classifyDomainRelationship("elsewedy.com", "elsewedyelectric.com")).toBe("group_candidate");
  });

  it("flags shared distinctive prefixes as group candidates", () => {
    // devkisteel.co.ke ↔ devkigroupke.co.ke
    expect(classifyDomainRelationship("devkisteel.co.ke", "devkigroupke.co.ke")).toBe("group_candidate");
  });

  it("does NOT group on generic shared prefixes", () => {
    // 'united' is a generic token — unitedairlines ≠ unitedscientific
    expect(classifyDomainRelationship("unitedairlines.com", "unitedscientific.com")).toBe("unrelated");
  });

  it("marks clear third parties as unrelated (observed misattributions)", () => {
    expect(classifyDomainRelationship("nfcnamibia.com", "multotec.com")).toBe("unrelated");
    expect(classifyDomainRelationship("lynxsupply.co.tz", "multotec.com")).toBe("unrelated");
    expect(classifyDomainRelationship("cdrl.org.uk", "poundland.co.uk")).toBe("unrelated");
  });
});
