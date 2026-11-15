import { describe, expect, it } from "vitest";
import { matchTender, SOLEY_TENDER_PROFILE, HUANDA_TENDER_PROFILE } from "@/server/tenders/relevance";

describe("matchTender (Soley profile)", () => {
  it("strong keyword in the title → high relevance", () => {
    const m = matchTender({
      title: "Supply and delivery of paving bricks, stock bricks and kerbs",
      description: null, category: null,
    }, SOLEY_TENDER_PROFILE);
    expect(m.relevance).toBe("high");
    expect(m.matchedCategories).toContain("construction materials");
  });

  it("keyword only in description/category → medium", () => {
    const m = matchTender({
      title: "Appointment of a service provider for municipal works",
      description: "Includes supply of cement and aggregate to stores",
      category: null,
    }, SOLEY_TENDER_PROFILE);
    expect(m.relevance).toBe("medium");
    expect(m.matchedKeywords.length).toBeGreaterThan(0);
  });

  it("generic procurement words alone never make a tender relevant", () => {
    const m = matchTender({
      title: "Provision of cleaning services for a period of three years",
      description: "General services as and when required",
      category: null,
    }, SOLEY_TENDER_PROFILE);
    expect(m.relevance).toBeNull();
    expect(m.matchedCategories).toEqual([]);
  });

  it("word-boundary matching: 'sand' does not match 'thousand'", () => {
    const m = matchTender({
      title: "Supply of ten thousand examination scripts",
      description: null, category: null,
    }, SOLEY_TENDER_PROFILE);
    expect(m.matchedKeywords.find((k) => k.startsWith("sand"))).toBeUndefined();
  });

  it("water treatment tender matches its category", () => {
    const m = matchTender({
      title: "Construction of a wastewater treatment works",
      description: null, category: null,
    }, SOLEY_TENDER_PROFILE);
    expect(m.relevance).toBe("high");
    expect(m.matchedCategories).toContain("water treatment");
  });

  // Real false positives caught live in production: these two real tender
  // titles used to score "low" relevance for Soley purely because they
  // share 2+ generic procurement-boilerplate phrases with Soley's
  // modifiers list ("supply and delivery", "period", "framework") - zero
  // actual topical overlap with industrial sourcing.
  it("a generic 'framework panel of service providers' tender is not relevant on boilerplate wording alone", () => {
    const m = matchTender({
      title: "Appointment of a Framework Panel of Suitably Qualified Service Providers for the Supply, Delivery and Installation of Factory-Built relocatable mobile facilities",
      description: null, category: null,
    }, SOLEY_TENDER_PROFILE);
    expect(m.relevance).toBeNull();
    expect(m.matchedCategories).toEqual([]);
  });

  it("a VMware software-licence renewal is not relevant just because it says 'procurement'", () => {
    const m = matchTender({
      title: "Appointment of a service provider for the procurement and extension of existing VMware subscription licence with maintenance for 15 months",
      description: null, category: null,
    }, SOLEY_TENDER_PROFILE);
    expect(m.relevance).toBeNull();
    expect(m.matchedCategories).toEqual([]);
  });
});

describe("matchTender (Huanda profile)", () => {
  it("furniture tender → high", () => {
    const m = matchTender({
      title: "Supply and delivery of office furniture",
      description: null, category: null,
    }, HUANDA_TENDER_PROFILE);
    expect(m.relevance).toBe("high");
    expect(m.matchedCategories).toContain("furniture");
  });

  it("construction tender is NOT relevant to Huanda", () => {
    const m = matchTender({
      title: "Supply and delivery of cement and building sand",
      description: null, category: null,
    }, HUANDA_TENDER_PROFILE);
    expect(m.relevance).toBeNull();
  });

  // Real false positive caught live in production: this exact tender title
  // used to score "low" relevance for Huanda purely from sharing Huanda's
  // modifiers ("supply and delivery", "period", "as and when required")
  // with zero actual home-goods/storage product overlap - "yellow plant" is
  // construction equipment, Soley's domain, not Huanda's.
  it("a 'yellow plant' (construction equipment) supply panel is not relevant just for sharing generic wording", () => {
    const m = matchTender({
      title: "Appointment of a panel of service providers for supply and delivery of yellow plant for a period of three (3) years on an as and when required basis",
      description: null, category: null,
    }, HUANDA_TENDER_PROFILE);
    expect(m.relevance).toBeNull();
    expect(m.matchedCategories).toEqual([]);
  });
});
