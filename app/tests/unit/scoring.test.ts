import { describe, expect, it } from "vitest";
import { computeFitScore, SCORING_VERSION } from "@/server/scoring/fitScore";
import { SOLEY_TARGET, HUANDA_TARGET } from "@/server/seed/brands";
import type { Brand } from "@/server/db/types";

const weights = { industry: 30, buyerRole: 25, sourcing: 20, signal: 15, geography: 10 };

const soley = { targetConfig: SOLEY_TARGET, scoringConfig: { weights } } as Pick<Brand, "targetConfig" | "scoringConfig">;
const huanda = { targetConfig: HUANDA_TARGET, scoringConfig: { weights } } as Pick<Brand, "targetConfig" | "scoringConfig">;

describe("computeFitScore", () => {
  it("scores an on-target Soley prospect highly", () => {
    const ex = computeFitScore({
      company: {
        displayName: "Nairobi Industrial Supplies",
        countryCode: "KE",
        industry: "Industrial equipment distribution",
        description: "Distributor of laboratory and testing equipment for manufacturers",
        buyerType: "technical distributor",
        buyingSignal: "looking for suppliers from China",
      },
      brand: soley,
      evidenceCount: 3,
      websiteReachable: true,
    });
    expect(ex.total).toBeGreaterThanOrEqual(70);
    expect(ex.confidence).toBeGreaterThanOrEqual(80);
    expect(ex.scoringVersion).toBe(SCORING_VERSION);
    const geo = ex.breakdown.find((b) => b.dimension === "geography")!;
    expect(geo.awarded).toBe(weights.geography);
  });

  it("scores an off-target company low and is brand-specific", () => {
    const input = {
      displayName: "Boutique Candle Studio",
      countryCode: "FR",
      industry: "handmade candles",
      description: "Small artisan candle maker selling direct to consumers",
      buyerType: "retail consumer brand",
      buyingSignal: null,
    };
    const forSoley = computeFitScore({ company: input, brand: soley, evidenceCount: 1, websiteReachable: true });
    const forHuanda = computeFitScore({ company: input, brand: huanda, evidenceCount: 1, websiteReachable: true });
    expect(forSoley.total).toBeLessThan(40);
    // Same company can score differently per brand (brand-specific evaluation).
    expect(forSoley.total).not.toBe(forHuanda.total);
  });

  it("is deterministic and reproducible", () => {
    const company = {
      displayName: "Test Co", countryCode: "ZA", industry: "mining equipment",
      description: "mining supplies", buyerType: "distributor", buyingSignal: null,
    };
    const a = computeFitScore({ company, brand: soley, evidenceCount: 2, websiteReachable: true });
    const b = computeFitScore({ company, brand: soley, evidenceCount: 2, websiteReachable: true });
    expect(a.total).toBe(b.total);
    expect(a.breakdown).toEqual(b.breakdown);
  });

  it("unknown facts score zero, not guesses", () => {
    const ex = computeFitScore({
      company: {
        displayName: "Unknown Co", countryCode: null, industry: null,
        description: null, buyerType: null, buyingSignal: null,
      },
      brand: soley,
      evidenceCount: 1,
      websiteReachable: null,
    });
    expect(ex.total).toBeLessThanOrEqual(15); // only incidental text matches possible
    expect(ex.breakdown.find((b) => b.dimension === "geography")!.awarded).toBe(0);
    expect(ex.confidence).toBeLessThan(50);
  });

  it("breakdown weights sum to 100 by default", () => {
    const ex = computeFitScore({
      company: {
        displayName: "X", countryCode: "GB", industry: "homeware retail",
        description: "homeware retailer importing private label storage",
        buyerType: "retail chain", buyingSignal: "private label sourcing",
      },
      brand: huanda,
    });
    const sum = ex.breakdown.reduce((s, b) => s + b.weight, 0);
    expect(sum).toBe(100);
  });
});
