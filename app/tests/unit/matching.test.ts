/**
 * Supplier matching engine unit tests (Stage 3d):
 *  - six weighted factors; unevidenced factors neutral, never invented
 *  - certifications: required-certs matching vs generic evidence
 *  - MOQ, capacity, lead time, shipping, price position
 *  - CSV parser edge cases
 */
import { describe, expect, it } from "vitest";
import { scoreMatch, MATCH_WEIGHTS } from "@/server/matching/engine";
import { parseCsv } from "@/server/matching/seeding";
import type { ManufacturerCapability, ProductRequirement } from "@/server/db/types";

function req(over: Partial<ProductRequirement> = {}): ProductRequirement {
  return {
    id: "r1", identityKey: "k", buyerCompanyId: "b1", awardLotId: null,
    categorySlug: "industrial-machinery", description: "pumps",
    specifications: {}, quantity: null, unit: null, targetPrice: null,
    currency: null, targetDeliveryDate: null, demandClass: "potential",
    sourceId: "s1", createdAt: "", updatedAt: "", ...over,
  };
}

function cap(attrs: Partial<ManufacturerCapability["attributes"]> = {}): ManufacturerCapability {
  return {
    id: "c1", companyId: "m1", categorySlug: "industrial-machinery",
    attributes: attrs, sourceId: "s1", createdAt: "", updatedAt: "",
  };
}

describe("match scoring", () => {
  it("weights sum to 100", () => {
    expect(Object.values(MATCH_WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it("fully unevidenced capability scores the neutral baseline, not zero", () => {
    const r = scoreMatch(req(), cap());
    expect(r.score).toBe(30); // 100 × 0.3
    expect(r.pricePosition).toBe("unknown");
    expect(r.complianceNotes).toContain("no certification evidence");
  });

  it("required certifications: partial coverage scores proportionally", () => {
    const r = scoreMatch(
      req({ specifications: { certifications: ["ISO 9001", "CE"] } }),
      cap({ certifications: ["ISO 9001"] }),
    );
    expect(r.explanation.factors.certifications!.value).toBe(0.5);
    expect(r.explanation.factors.certifications!.evidenced).toBe(true);
    expect(r.explanation.factors.certifications!.note).toContain("1/2");
  });

  it("MOQ exceeding the required quantity is heavily penalised", () => {
    const good = scoreMatch(req({ quantity: 500 }), cap({ moq: 100 }));
    expect(good.explanation.factors.moq!.value).toBe(1);
    const bad = scoreMatch(req({ quantity: 50 }), cap({ moq: 1000 }));
    expect(bad.explanation.factors.moq!.value).toBe(0.1);
  });

  it("lead time is judged against the delivery date, not absolutely", () => {
    const tight = scoreMatch(
      req({ targetDeliveryDate: "2026-11-20" }),
      cap({ leadTimeDays: 30 }),
      { nowIso: "2026-11-10" },
    );
    expect(tight.explanation.factors.leadTime!.value).toBe(0.1); // -20d slack
    const comfortable = scoreMatch(
      req({ targetDeliveryDate: "2027-02-01" }),
      cap({ leadTimeDays: 30 }),
      { nowIso: "2026-11-10" },
    );
    expect(comfortable.explanation.factors.leadTime!.value).toBe(1);
  });

  it("export history to the buyer country beats generic shipping options", () => {
    const exporter = scoreMatch(
      req(), cap({ exportCountries: ["ZA"], shippingOptions: ["sea"] }),
      { buyerCountryCode: "za" },
    );
    expect(exporter.explanation.factors.shipping!.value).toBe(1);
    const generic = scoreMatch(req(), cap({ shippingOptions: ["FOB"] }), { buyerCountryCode: "ZA" });
    expect(generic.explanation.factors.shipping!.value).toBe(0.6);
  });

  it("price position only stated when BOTH sides carry a price", () => {
    const both = scoreMatch(req({ targetPrice: 100 }), cap({ priceIndication: 88 }));
    expect(both.pricePosition).toBe("below_target");
    const above = scoreMatch(req({ targetPrice: 100 }), cap({ priceIndication: 120 }));
    expect(above.pricePosition).toBe("above_target");
    const oneSided = scoreMatch(req(), cap({ priceIndication: 88 }));
    expect(oneSided.pricePosition).toBe("unknown");
    expect(oneSided.explanation.factors.price!.evidenced).toBe(false);
  });

  it("perfect manufacturer approaches 100", () => {
    const r = scoreMatch(
      req({
        specifications: { certifications: ["ISO 9001"] }, quantity: 500,
        targetPrice: 100, targetDeliveryDate: "2027-03-01",
      }),
      cap({
        certifications: ["ISO 9001", "CE"], monthlyCapacity: 5000, moq: 50,
        leadTimeDays: 20, exportCountries: ["ZA"], shippingOptions: ["sea"],
        priceIndication: 90,
      }),
      { buyerCountryCode: "ZA", nowIso: "2026-11-10" },
    );
    expect(r.score).toBeGreaterThanOrEqual(95);
  });
});

describe("CSV parser", () => {
  it("handles quoted fields, embedded commas and CRLF", () => {
    const rows = parseCsv('a,b,c\r\n"1,000","say ""hi""",x\r\n2,3,4\n');
    expect(rows).toEqual([
      ["a", "b", "c"],
      ["1,000", 'say "hi"', "x"],
      ["2", "3", "4"],
    ]);
  });

  it("skips blank lines", () => {
    const rows = parseCsv("a,b\n\n1,2\n,\n");
    expect(rows).toEqual([["a", "b"], ["1", "2"]]);
  });
});
