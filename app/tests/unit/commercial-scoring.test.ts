/**
 * Commercial scoring engine unit tests (Stage 3b, design §9):
 *  - demand evidence values and fit caps (inferred ≤ 60, potential ≤ 40)
 *  - unevidenced components score the neutral 0.3, never invented values
 *  - confidence is evidence completeness, computed separately from fit
 *  - per-brand weight overrides apply
 */
import { describe, expect, it } from "vitest";
import {
  computeCommercialScore, DEFAULT_COMMERCIAL_WEIGHTS, DEMAND_EVIDENCE_VALUE,
  DEMAND_FIT_CAP, NEUTRAL,
} from "@/server/pipeline/scoring";

describe("commercial scoring", () => {
  it("demand evidence values match the design table", () => {
    expect(DEMAND_EVIDENCE_VALUE.confirmed).toBe(1.0);
    expect(DEMAND_EVIDENCE_VALUE.publicly_announced).toBe(0.75);
    expect(DEMAND_EVIDENCE_VALUE.inferred).toBe(0.35);
    expect(DEMAND_EVIDENCE_VALUE.potential).toBe(0.15);
    expect(DEMAND_FIT_CAP.inferred).toBe(60);
    expect(DEMAND_FIT_CAP.potential).toBe(40);
  });

  it("default weights sum to 100", () => {
    const sum = Object.values(DEFAULT_COMMERCIAL_WEIGHTS).reduce((a, b) => a + b, 0);
    expect(sum).toBe(100);
  });

  it("fully-evidenced confirmed demand scores high and uncapped", () => {
    const all = Object.fromEntries(
      ["buyerCredibility", "buyerAuthority", "productMatch", "quantityValue",
        "buyerAccessibility", "supplierAvailability", "regulatoryFeasibility",
        "shippingFeasibility", "expectedMargin", "timeSensitivity"]
        .map((k) => [k, 1]),
    );
    const r = computeCommercialScore({ demandClass: "confirmed", components: all });
    expect(r.fit).toBe(100);
    expect(r.confidence).toBe(1);
  });

  it("inferred demand caps fit at 60 even with perfect evidence", () => {
    const all = Object.fromEntries(
      ["buyerCredibility", "buyerAuthority", "productMatch", "quantityValue",
        "buyerAccessibility", "supplierAvailability", "regulatoryFeasibility",
        "shippingFeasibility", "expectedMargin", "timeSensitivity"]
        .map((k) => [k, 1]),
    );
    const r = computeCommercialScore({ demandClass: "inferred", components: all });
    // 85 points of fully-evidenced components + 15 × 0.35 demand evidence
    expect(r.fitUncapped).toBe(90.3);
    expect(r.fit).toBe(60);
    expect(r.cap).toBe(60);
  });

  it("potential demand caps fit at 40", () => {
    const all = Object.fromEntries(
      ["buyerCredibility", "buyerAuthority", "productMatch", "quantityValue",
        "buyerAccessibility", "supplierAvailability", "regulatoryFeasibility",
        "shippingFeasibility", "expectedMargin", "timeSensitivity"]
        .map((k) => [k, 1]),
    );
    const r = computeCommercialScore({ demandClass: "potential", components: all });
    expect(r.fit).toBe(40);
  });

  it("unevidenced components score the neutral value and drag confidence down", () => {
    const r = computeCommercialScore({
      demandClass: "publicly_announced",
      components: { productMatch: 0.9 }, // 1 of 11 evidenced
    });
    expect(r.explanation.components.quantityValue!.value).toBe(NEUTRAL);
    expect(r.explanation.components.quantityValue!.evidenced).toBe(false);
    expect(r.explanation.components.productMatch!.value).toBe(0.9);
    expect(r.confidence).toBe(Math.round((2 / 11) * 100) / 100); // demand + productMatch
    // fit is the weighted sum with neutrals — never zero, never invented
    const expected = 15 * 0.75 + 12 * 0.9 + (100 - 15 - 12) * NEUTRAL;
    expect(r.fit).toBe(Math.round(expected * 10) / 10);
  });

  it("per-brand weight overrides change the fit", () => {
    const input = {
      demandClass: "confirmed" as const,
      components: { productMatch: 1, buyerAuthority: 0 },
    };
    const standard = computeCommercialScore(input);
    const productHeavy = computeCommercialScore(input, {
      ...DEFAULT_COMMERCIAL_WEIGHTS, productMatch: 40, demandEvidence: 10,
      buyerCredibility: 5, buyerAuthority: 5, quantityValue: 5,
      buyerAccessibility: 5, supplierAvailability: 5, regulatoryFeasibility: 5,
      shippingFeasibility: 5, expectedMargin: 5, timeSensitivity: 10,
    });
    expect(productHeavy.fit).toBeGreaterThan(standard.fit);
  });

  it("out-of-range component values are clamped to 0–1", () => {
    const r = computeCommercialScore({
      demandClass: "confirmed",
      components: { productMatch: 1.7, buyerAuthority: -3 },
    });
    expect(r.explanation.components.productMatch!.value).toBe(1);
    expect(r.explanation.components.buyerAuthority!.value).toBe(0);
  });
});
