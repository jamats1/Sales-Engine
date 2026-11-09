import { describe, expect, it } from "vitest";
import {
  computeComposite, mapFitScoreToQualification, missingDimensions,
  validateDimension, validateQualificationDimensions,
  type QualificationDimensions,
} from "@/server/scoring/qualification";
import type { ScoreExplanation } from "@/server/db/types";

const dims = (over: Partial<QualificationDimensions> = {}): QualificationDimensions => ({
  icpFit: null, productRelevance: null, buyingIntent: null,
  contactQuality: null, evidenceConfidence: null, commercialPotential: null,
  ...over,
});

describe("computeComposite", () => {
  it("returns null when every dimension is null (never disguises unassessed)", () => {
    expect(computeComposite(dims())).toBeNull();
  });
  it("averages present dimensions only", () => {
    expect(computeComposite(dims({ icpFit: 80, evidenceConfidence: 40 }))).toBe(60);
  });
  it("uses all six when present", () => {
    expect(computeComposite(dims({
      icpFit: 60, productRelevance: 60, buyingIntent: 60,
      contactQuality: 60, evidenceConfidence: 60, commercialPotential: 60,
    }))).toBe(60);
  });
});

describe("dimension validation", () => {
  it("accepts null (not yet assessed)", () => {
    expect(() => validateDimension(null, "icpFit")).not.toThrow();
  });
  it("accepts integers 0–100", () => {
    expect(() => validateDimension(0, "icpFit")).not.toThrow();
    expect(() => validateDimension(100, "icpFit")).not.toThrow();
  });
  it("rejects out-of-range and non-integer values", () => {
    expect(() => validateDimension(-1, "icpFit")).toThrow();
    expect(() => validateDimension(101, "icpFit")).toThrow();
    expect(() => validateDimension(50.5, "icpFit")).toThrow();
    expect(() => validateQualificationDimensions(dims({ buyingIntent: 200 }))).toThrow();
  });
});

describe("missingDimensions", () => {
  it("lists exactly the null dimensions", () => {
    expect(missingDimensions(dims({ icpFit: 50 }))).toEqual([
      "productRelevance", "buyingIntent", "contactQuality", "evidenceConfidence", "commercialPotential",
    ]);
    expect(missingDimensions(dims({
      icpFit: 1, productRelevance: 1, buyingIntent: 1,
      contactQuality: 1, evidenceConfidence: 1, commercialPotential: 1,
    }))).toEqual([]);
  });
});

const EXPLANATION: ScoreExplanation = {
  weights: { industry: 30, buyerRole: 25, sourcing: 20, signal: 15, geography: 10 },
  breakdown: [
    { dimension: "industry", weight: 30, awarded: 30, matched: ["medical"], reason: "r" },
    { dimension: "buyerRole", weight: 25, awarded: 25, matched: ["importer"], reason: "r" },
    { dimension: "sourcing", weight: 20, awarded: 10, matched: ["import"], reason: "r" },
    { dimension: "signal", weight: 15, awarded: 0, matched: [], reason: "r" },
    { dimension: "geography", weight: 10, awarded: 10, matched: ["KE"], reason: "r" },
  ],
  total: 75, confidence: 60,
  computedAt: "2026-01-01T00:00:00.000Z", scoringVersion: "fit-1.1.0",
};

describe("mapFitScoreToQualification", () => {
  it("maps fit-1.1.0 dimensions into the six-dimension model", () => {
    const m = mapFitScoreToQualification(EXPLANATION);
    // icpFit = (30+25+10) / (30+25+10) = 100
    expect(m.dimensions.icpFit).toBe(100);
    // productRelevance = 10/20 = 50
    expect(m.dimensions.productRelevance).toBe(50);
    // buyingIntent = 0/15 = 0 (explicit signal keywords, not invented)
    expect(m.dimensions.buyingIntent).toBe(0);
    expect(m.dimensions.evidenceConfidence).toBe(60);
    // never invented:
    expect(m.dimensions.contactQuality).toBeNull();
    expect(m.dimensions.commercialPotential).toBeNull();
    // composite = gated total
    expect(m.composite).toBe(75);
    expect(m.model).toBe("fit-1.1.0");
    expect(m.scoringVersion).toBe("fit-1.1.0");
  });

  it("records missing dimensions in explanations so the composite cannot disguise them", () => {
    const m = mapFitScoreToQualification(EXPLANATION);
    expect(m.explanations.missingDimensions).toEqual(["contactQuality", "commercialPotential"]);
    expect(m.explanations.mappedFrom).toBe("fit-1.1.0");
  });

  it("preserves gate information", () => {
    const gated: ScoreExplanation = {
      ...EXPLANATION, total: 39,
      gate: { applied: true, reason: "no buyer evidence", rawTotal: 75, cappedAt: 39 },
    };
    const m = mapFitScoreToQualification(gated);
    expect(m.composite).toBe(39);
    expect((m.explanations.gate as { applied: boolean }).applied).toBe(true);
  });

  it("returns null for a dimension whose weight is 0 (disabled)", () => {
    const noSignal: ScoreExplanation = {
      ...EXPLANATION,
      weights: { industry: 35, buyerRole: 30, sourcing: 25, signal: 0, geography: 10 },
      breakdown: EXPLANATION.breakdown.map((b) =>
        b.dimension === "signal" ? { ...b, weight: 0, awarded: 0 } : b),
    };
    const m = mapFitScoreToQualification(noSignal);
    expect(m.dimensions.buyingIntent).toBeNull();
  });
});
