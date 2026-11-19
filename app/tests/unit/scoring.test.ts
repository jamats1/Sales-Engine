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

describe("buyer-relevance gate (fit-1.1.0)", () => {
  it("caps off-target sectors even when generic keywords match (VA TechTrade lesson)", () => {
    // An electronics retailer: buyer/sourcing keywords match, but Huanda's
    // negative list contains "electronics" → capped below the high-fit band.
    const ex = computeFitScore({
      company: {
        displayName: "VA TechTrade", countryCode: "IE",
        industry: null, description: "Irish retailer of refurbished electronics",
        buyerType: "retailer", buyingSignal: null,
      },
      brand: huanda,
      evidenceCount: 3,
      websiteReachable: true,
      // Strong generic buyer/sourcing keywords → raw score would be high…
      evidenceSnippets: ["wholesale trade and bulk distribution of refurbished electronics", "importer and wholesaler of gadgets"],
    });
    expect(ex.gate?.applied).toBe(true);
    expect(ex.gate?.reason).toContain("electronics");
    expect(ex.total).toBeLessThanOrEqual(49);
    expect(ex.gate!.rawTotal).toBeGreaterThan(ex.total); // cap actually bit
  });

  it("caps companies with zero buyer-role and sourcing evidence at 39", () => {
    // Matches industry + geography only — a manufacturer in the right country
    // that shows no buyer/wholesale/import behaviour whatsoever.
    const ex = computeFitScore({
      company: {
        displayName: "Quiet Cement Plant", countryCode: "ZA",
        industry: "cement manufacturing", description: "cement plant",
        buyerType: null, buyingSignal: null,
      },
      brand: soley,
      evidenceCount: 1,
      websiteReachable: true,
    });
    const buyer = ex.breakdown.find((b) => b.dimension === "buyerRole")!;
    const sourcing = ex.breakdown.find((b) => b.dimension === "sourcing")!;
    expect(buyer.awarded + sourcing.awarded).toBe(0);
    expect(ex.gate?.applied).toBe(true);
    expect(ex.total).toBeLessThanOrEqual(39);
  });

  it("does not gate companies with credible buyer evidence", () => {
    const ex = computeFitScore({
      company: {
        displayName: "Nairobi Industrial Supplies", countryCode: "KE",
        industry: "Industrial equipment distribution",
        description: "Distributor of laboratory and testing equipment for manufacturers",
        buyerType: "technical distributor", buyingSignal: "looking for suppliers from China",
      },
      brand: soley,
      evidenceCount: 3,
      websiteReachable: true,
    });
    expect(ex.gate).toBeUndefined();
    expect(ex.total).toBeGreaterThanOrEqual(70);
  });

  it("word boundaries prevent substring false positives", () => {
    // "retailing" must not match the keyword "retail"; "detail" must not match "tail".
    const ex = computeFitScore({
      company: {
        displayName: "Detailing World", countryCode: "GB",
        industry: null, description: "car detailing and valeting services",
        buyerType: null, buyingSignal: null,
      },
      brand: huanda,
      evidenceCount: 1,
    });
    const industry = ex.breakdown.find((b) => b.dimension === "industry")!;
    expect(industry.matched).not.toContain("retail");
  });

  it("banks are capped for both brands via negative keywords", () => {
    const bank = {
      displayName: "Merchant Bank", countryCode: "GB", industry: "banking",
      description: "retail banking and insurance services", buyerType: null, buyingSignal: null,
    };
    const forHuanda = computeFitScore({ company: bank, brand: huanda, evidenceCount: 2 });
    const forSoley = computeFitScore({ company: { ...bank, countryCode: "ZA" }, brand: soley, evidenceCount: 2 });
    expect(forHuanda.gate?.applied).toBe(true);
    expect(forHuanda.total).toBeLessThanOrEqual(49);
    expect(forSoley.gate?.applied).toBe(true);
    expect(forSoley.total).toBeLessThanOrEqual(49);
  });
});

/**
 * ICP segment-aware scoring (the "Phase 2G" fix): a segment lets a
 * discovery job score candidates against a narrower targeting definition
 * than the brand default, instead of segments being pure bookkeeping that
 * scoring never reads. Minimal synthetic brand/segment fixtures here,
 * deliberately avoiding SOLEY_TARGET's broad real-world keyword lists, so
 * each assertion isolates exactly one mechanism.
 */
describe("computeFitScore with an ICP segment", () => {
  const narrowBrand = {
    targetConfig: {
      positioning: "", geography: "", defaultCountries: ["ZA", "KE"],
      industries: ["mining", "construction"], buyerTypes: ["mine", "contractor"],
      industryKeywords: [], buyerKeywords: [], signalKeywords: [],
    },
    scoringConfig: { weights },
  } as Pick<Brand, "targetConfig" | "scoringConfig">;

  const waterTestingSegment = {
    industries: ["water testing laboratory"],
    buyerProfiles: ["water utility"],
    countries: [] as string[], // deliberately empty - must fall back to the brand's
    productCategories: [] as string[],
    exclusionCriteria: [] as string[],
    scoringWeights: null,
  };

  const waterLab = {
    displayName: "Rift Valley Water Testing Laboratory", countryCode: "ZA",
    industry: "water testing laboratory", description: null,
    buyerType: "water utility", buyingSignal: null,
  };

  it("scores low on the brand default (no overlap with mining/construction)", () => {
    const ex = computeFitScore({ company: waterLab, brand: narrowBrand, evidenceCount: 1 });
    expect(ex.breakdown.find((b) => b.dimension === "industry")!.awarded).toBe(0);
    expect(ex.breakdown.find((b) => b.dimension === "buyerRole")!.awarded).toBe(0);
  });

  it("scores the SAME company highly once scored against its matching segment", () => {
    const ex = computeFitScore({ company: waterLab, brand: narrowBrand, evidenceCount: 1, segment: waterTestingSegment });
    expect(ex.breakdown.find((b) => b.dimension === "industry")!.awarded).toBeGreaterThan(0);
    expect(ex.breakdown.find((b) => b.dimension === "buyerRole")!.awarded).toBeGreaterThan(0);
  });

  it("falls back to the brand's countries when the segment leaves geography empty", () => {
    const ex = computeFitScore({ company: waterLab, brand: narrowBrand, evidenceCount: 1, segment: waterTestingSegment });
    // waterTestingSegment.countries is [] - ZA must still match via the brand default.
    expect(ex.breakdown.find((b) => b.dimension === "geography")!.awarded).toBe(weights.geography);
  });

  it("a segment's own countries list, when given, replaces the brand's", () => {
    const segmentWithCountries = { ...waterTestingSegment, countries: ["KE"] };
    const ex = computeFitScore({ company: waterLab, brand: narrowBrand, evidenceCount: 1, segment: segmentWithCountries });
    // Company is in ZA, which is in the BRAND's list but not the segment's own - must score 0, not fall back.
    expect(ex.breakdown.find((b) => b.dimension === "geography")!.awarded).toBe(0);
  });

  it("a segment's own scoringWeights override the brand's default weights", () => {
    const heavyGeography = { ...waterTestingSegment, scoringWeights: { industry: 10, buyerRole: 10, sourcing: 10, signal: 10, geography: 60 } };
    const ex = computeFitScore({ company: waterLab, brand: narrowBrand, evidenceCount: 1, segment: heavyGeography });
    expect(ex.weights.geography).toBe(60);
    expect(ex.breakdown.find((b) => b.dimension === "geography")!.weight).toBe(60);
  });

  it("a segment's exclusionCriteria gate the score, same as the brand's negativeKeywords", () => {
    const excluded = { ...waterTestingSegment, exclusionCriteria: ["water testing"] };
    const ex = computeFitScore({ company: waterLab, brand: narrowBrand, evidenceCount: 1, segment: excluded });
    expect(ex.gate?.applied).toBe(true);
    expect(ex.gate?.reason).toContain("water testing");
  });

  it("a segment's productCategories count toward the sourcing dimension", () => {
    const segmentWithProducts = { ...waterTestingSegment, productCategories: ["turbidity meter"] };
    const companyMentioningProduct = { ...waterLab, description: "We supply and calibrate turbidity meter equipment for municipal clients" };
    const withoutProduct = computeFitScore({ company: companyMentioningProduct, brand: narrowBrand, evidenceCount: 1, segment: waterTestingSegment });
    const withProduct = computeFitScore({ company: companyMentioningProduct, brand: narrowBrand, evidenceCount: 1, segment: segmentWithProducts });
    expect(withProduct.breakdown.find((b) => b.dimension === "sourcing")!.awarded)
      .toBeGreaterThan(withoutProduct.breakdown.find((b) => b.dimension === "sourcing")!.awarded);
  });

  it("omitting segment entirely is unchanged from today's behavior (backward compatible)", () => {
    const withUndefinedSegment = computeFitScore({ company: waterLab, brand: narrowBrand, evidenceCount: 1 });
    const withExplicitUndefined = computeFitScore({ company: waterLab, brand: narrowBrand, evidenceCount: 1, segment: undefined });
    // computedAt is a fresh timestamp on every call, so compare everything else.
    const { computedAt: _a, ...a } = withUndefinedSegment;
    const { computedAt: _b, ...b } = withExplicitUndefined;
    expect(a).toEqual(b);
  });
});
