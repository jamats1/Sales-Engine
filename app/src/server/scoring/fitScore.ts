import type {
  Brand, NewCompany, ScoreBreakdownItem, ScoreExplanation, ScoringWeights,
} from "@/server/db/types";

/**
 * Deterministic, reproducible brand fit scoring (PRD §7.2).
 * Weights: industry 30 / buyer role 25 / sourcing relevance 20 /
 * buying signal 15 / geography 10 (configurable per brand).
 * Confidence is computed separately from evidence strength.
 * Unknown facts contribute 0 — never guessed.
 */

export const SCORING_VERSION = "fit-1.0.0";

export interface ScoringInput {
  company: Pick<NewCompany, "displayName" | "countryCode" | "industry" | "description" | "buyerType" | "buyingSignal">;
  brand: Pick<Brand, "targetConfig" | "scoringConfig">;
  /** Free-text snippets retrieved from evidence (e.g. homepage title/meta). */
  evidenceSnippets?: string[];
  /** Number of independent evidence items backing this company. */
  evidenceCount?: number;
  /** True when the company website was confirmed reachable. Null = unknown. */
  websiteReachable?: boolean | null;
}

function keywordHits(text: string, keywords: string[]): string[] {
  const hay = text.toLowerCase();
  const hits = new Set<string>();
  for (const kw of keywords) {
    const k = kw.toLowerCase().trim();
    if (k && hay.includes(k)) hits.add(kw.trim());
  }
  return [...hits];
}

export function computeFitScore(input: ScoringInput): ScoreExplanation {
  const { company, brand } = input;
  const weights: ScoringWeights = brand.scoringConfig?.weights ?? {
    industry: 30, buyerRole: 25, sourcing: 20, signal: 15, geography: 10,
  };
  const tc = brand.targetConfig;
  const text = [
    company.displayName, company.industry, company.description,
    company.buyerType, company.buyingSignal, ...(input.evidenceSnippets ?? []),
  ].filter(Boolean).join(" \n ");

  const breakdown: ScoreBreakdownItem[] = [];

  // 1. Industry fit — keyword overlap between company text and target industries/keywords.
  const industryHits = [
    ...keywordHits(company.industry ?? "", tc.industries ?? []),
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
    ...keywordHits(company.buyerType ?? "", tc.buyerTypes ?? []),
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
  const sourcingHits = keywordHits(text, [
    "import", "importer", "wholesale", "distributor", "distribution", "sourcing",
    "procurement", "supply chain", "supplier", "manufacturer", "oem", "odm",
    "private label", "own brand", "trade", "bulk",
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

  // 5. Geography fit — ISO country in the brand's target list.
  const cc = (company.countryCode ?? "").toUpperCase();
  const inTarget = !!cc && (tc.defaultCountries ?? []).includes(cc);
  breakdown.push({
    dimension: "geography", weight: weights.geography,
    awarded: inTarget ? weights.geography : 0,
    matched: inTarget ? [cc] : [],
    reason: cc
      ? inTarget
        ? `${cc} is in the brand's target geography.`
        : `${cc} is outside the brand's default target geography.`
      : "Country unknown.",
  });

  const total = Math.round(breakdown.reduce((s, b) => s + b.awarded, 0) * 100) / 100;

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
  };
}
