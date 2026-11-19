import type {
  Brand, IcpSegment, NewCompany, ScoreBreakdownItem, ScoreExplanation, ScoringWeights,
} from "@/server/db/types";

/**
 * Deterministic, reproducible brand fit scoring (PRD §7.2).
 * Weights: industry 30 / buyer role 25 / sourcing relevance 20 /
 * buying signal 15 / geography 10 (configurable per brand).
 * Confidence is computed separately from evidence strength.
 * Unknown facts contribute 0 — never guessed.
 */

/**
 * fit-1.1.0 changes (qualification hardening):
 *  - word-boundary keyword matching (no substring false positives)
 *  - buyer-relevance gate: high totals require credible buyer/sourcing
 *    evidence, not industry keywords alone
 *  - per-brand negative keywords: off-target sectors (banks, fashion,
 *    electronics…) are capped and routed to review
 */
export const SCORING_VERSION = "fit-1.1.0";

/** Caps applied by the buyer-relevance gate. */
const CAP_NO_BUYER_EVIDENCE = 39;
const CAP_THIN_BUYER_EVIDENCE = 59;
const CAP_OFF_TARGET_SECTOR = 49;
/** Minimum share of the combined buyerRole+sourcing weight for "credible". */
const BUYER_CREDIBILITY_RATIO = 0.34;

export interface ScoringInput {
  company: Pick<NewCompany, "displayName" | "countryCode" | "industry" | "description" | "buyerType" | "buyingSignal">;
  brand: Pick<Brand, "targetConfig" | "scoringConfig">;
  /** Free-text snippets retrieved from evidence (e.g. homepage title/meta). */
  evidenceSnippets?: string[];
  /** Number of independent evidence items backing this company. */
  evidenceCount?: number;
  /** True when the company website was confirmed reachable. Null = unknown. */
  websiteReachable?: boolean | null;
  /**
   * When given, scores against THIS segment's own targeting instead of the
   * brand's default targetConfig - per field, with a fallback to the
   * brand default for any field the segment left empty (a segment that
   * only narrows industries shouldn't suddenly match zero countries).
   * Keyword lists (industryKeywords/buyerKeywords/signalKeywords) have no
   * segment-level equivalent and always come from the brand, same as today.
   */
  segment?: Pick<IcpSegment, "industries" | "buyerProfiles" | "countries" | "productCategories" | "exclusionCriteria" | "scoringWeights">;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Word-boundary keyword matching: "retail" must not match inside
 * "retailing" or "detail". Single-word keywords also match a simple
 * plural ("store"→"stores", "mine"→"mines"); multi-word phrases match
 * as exact phrases.
 */
function keywordHits(text: string, keywords: string[]): string[] {
  const hay = text.toLowerCase();
  const hits = new Set<string>();
  for (const kw of keywords) {
    const k = kw.toLowerCase().trim();
    if (!k) continue;
    const singleWord = !/[\s\-]/.test(k);
    const plural = singleWord && !k.endsWith("s") ? "(?:e?s)?" : "";
    const re = new RegExp(`(?<![a-z0-9])${escapeRegExp(k)}${plural}(?![a-z0-9])`, "i");
    if (re.test(hay)) hits.add(kw.trim());
  }
  return [...hits];
}

export function computeFitScore(input: ScoringInput): ScoreExplanation {
  const { company, brand, segment } = input;
  const weights: ScoringWeights = segment?.scoringWeights ?? brand.scoringConfig?.weights ?? {
    industry: 30, buyerRole: 25, sourcing: 20, signal: 15, geography: 10,
  };
  const tc = brand.targetConfig;
  // Per-field fallback: a segment that only defines (say) industries
  // still uses the brand's own buyer types/countries for everything it
  // left empty, rather than matching nothing on those dimensions.
  const targetIndustries = segment?.industries?.length ? segment.industries : (tc.industries ?? []);
  const targetBuyerTypes = segment?.buyerProfiles?.length ? segment.buyerProfiles : (tc.buyerTypes ?? []);
  const targetCountries = segment?.countries?.length ? segment.countries : (tc.defaultCountries ?? []);
  const negativeKeywords = [...(tc.negativeKeywords ?? []), ...(segment?.exclusionCriteria ?? [])];
  const text = [
    company.displayName, company.industry, company.description,
    company.buyerType, company.buyingSignal, ...(input.evidenceSnippets ?? []),
  ].filter(Boolean).join(" \n ");

  const breakdown: ScoreBreakdownItem[] = [];

  // 1. Industry fit — keyword overlap between company text and target industries/keywords.
  const industryHits = [
    ...keywordHits(company.industry ?? "", targetIndustries),
    ...keywordHits(text, tc.industryKeywords ?? []),
  ];
  const industryRatio = Math.min(1, industryHits.length / 3);
  breakdown.push({
    dimension: "industry", weight: weights.industry,
    awarded: Math.round(weights.industry * industryRatio * 100) / 100,
    matched: [...new Set(industryHits)].slice(0, 8),
    reason: industryHits.length
      ? `Matched ${industryHits.length} industry signal(s).`
      : "No industry keywords matched; industry unknown or off-target.",
  });

  // 2. Buyer role/type fit.
  const buyerHits = [
    ...keywordHits(company.buyerType ?? "", targetBuyerTypes),
    ...keywordHits(text, tc.buyerKeywords ?? []),
  ];
  const buyerRatio = Math.min(1, buyerHits.length / 2);
  breakdown.push({
    dimension: "buyerRole", weight: weights.buyerRole,
    awarded: Math.round(weights.buyerRole * buyerRatio * 100) / 100,
    matched: [...new Set(buyerHits)].slice(0, 8),
    reason: buyerHits.length
      ? `Matched buyer-type signal(s): ${[...new Set(buyerHits)].slice(0, 3).join(", ")}.`
      : "No buyer-type signals found.",
  });

  // 3. Sourcing relevance — does the company look like it buys/imports products?
  // A segment's own product categories count as sourcing-relevant too (e.g.
  // "CMM machines" mentioned on a company's site is real sourcing signal
  // for the "CMM and metrology buyers" segment specifically).
  const sourcingHits = keywordHits(text, [
    "import", "importer", "wholesale", "distributor", "distribution", "sourcing",
    "procurement", "supply chain", "supplier", "manufacturer", "oem", "odm",
    "private label", "own brand", "trade", "bulk",
    ...(segment?.productCategories ?? []),
  ]);
  const sourcingRatio = Math.min(1, sourcingHits.length / 3);
  breakdown.push({
    dimension: "sourcing", weight: weights.sourcing,
    awarded: Math.round(weights.sourcing * sourcingRatio * 100) / 100,
    matched: sourcingHits.slice(0, 8),
    reason: sourcingHits.length
      ? "Company shows sourcing/import/wholesale activity."
      : "No sourcing-relevance signals found.",
  });

  // 4. Buying signal strength.
  const signalHits = [
    ...keywordHits(company.buyingSignal ?? "", tc.signalKeywords ?? []),
    ...keywordHits(text, tc.signalKeywords ?? []),
  ];
  const signalRatio = signalHits.length > 0 ? Math.min(1, signalHits.length / 2) : 0;
  breakdown.push({
    dimension: "signal", weight: weights.signal,
    awarded: Math.round(weights.signal * signalRatio * 100) / 100,
    matched: [...new Set(signalHits)].slice(0, 6),
    reason: signalHits.length
      ? "Explicit buying signal detected."
      : "No explicit buying signal recorded (unknown facts score 0).",
  });

  // 5. Geography fit — ISO country in the target list.
  const cc = (company.countryCode ?? "").toUpperCase();
  const inTarget = !!cc && targetCountries.includes(cc);
  breakdown.push({
    dimension: "geography", weight: weights.geography,
    awarded: inTarget ? weights.geography : 0,
    matched: inTarget ? [cc] : [],
    reason: cc
      ? inTarget
        ? `${cc} is in the target geography.`
        : `${cc} is outside the target geography.`
      : "Country unknown.",
  });

  const rawTotal = Math.round(breakdown.reduce((s, b) => s + b.awarded, 0) * 100) / 100;

  // ── Buyer-relevance gate (fit-1.1.0) ─────────────────────────
  // A high fit score must be earned by credible BUYER relevance, not by
  // industry keyword overlap alone (the VA TechTrade lesson: an electronics
  // retailer scored 92.5 for a homeware brand on generic keywords).
  const buyerAwarded =
    (breakdown.find((b) => b.dimension === "buyerRole")?.awarded ?? 0) +
    (breakdown.find((b) => b.dimension === "sourcing")?.awarded ?? 0);
  const buyerMax = weights.buyerRole + weights.sourcing;
  const buyerCredibility = buyerMax > 0 ? buyerAwarded / buyerMax : 0;

  const negativeHits = keywordHits(text, negativeKeywords);

  let gate: ScoreExplanation["gate"];
  if (negativeHits.length > 0) {
    gate = {
      applied: true,
      reason: `Off-target sector signal(s): ${negativeHits.slice(0, 4).join(", ")} — routed to review regardless of keyword fit.`,
      rawTotal,
      cappedAt: CAP_OFF_TARGET_SECTOR,
    };
  } else if (buyerCredibility === 0) {
    gate = {
      applied: true,
      reason: "No buyer-role or sourcing evidence at all — industry keywords alone cannot qualify a prospect.",
      rawTotal,
      cappedAt: CAP_NO_BUYER_EVIDENCE,
    };
  } else if (buyerCredibility < BUYER_CREDIBILITY_RATIO) {
    gate = {
      applied: true,
      reason: `Thin buyer relevance (${Math.round(buyerCredibility * 100)}% of buyer/sourcing weight) — below the credibility threshold.`,
      rawTotal,
      cappedAt: CAP_THIN_BUYER_EVIDENCE,
    };
  }
  const total = gate ? Math.min(rawTotal, gate.cappedAt) : rawTotal;

  // Confidence — evidence strength, independent of fit.
  let confidence = 0;
  const ec = input.evidenceCount ?? 0;
  if (ec > 0) confidence += 30;
  if (ec >= 2) confidence += 20;
  if (input.websiteReachable === true) confidence += 30;
  if (company.industry || company.description) confidence += 10;
  if (company.countryCode) confidence += 10;
  confidence = Math.min(100, confidence);

  return {
    weights, breakdown, total, confidence,
    computedAt: new Date().toISOString(), scoringVersion: SCORING_VERSION,
    ...(gate ? { gate } : {}),
  };
}
