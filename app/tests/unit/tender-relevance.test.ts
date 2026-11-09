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
});
