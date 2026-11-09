/**
 * Commercial scoring engine (Stage 3b, design v2 §9).
 *
 * commercial_fit (0–100) = weighted sum of eleven components, each 0–1.
 * Hard rules:
 *  - confidence (0–1) is computed SEPARATELY from evidence completeness;
 *    never merged into fit.
 *  - Fit never upgrades demand class.
 *  - Inferred demand caps fit at 60; potential caps at 40.
 *  - Unevidenced components score a neutral 0.3 and drag confidence down —
 *    values are never invented.
 *
 * Weights default below; brands override via scoringConfig.commercial.
 */

import type { CommercialWeights, DemandClass } from "@/server/db/types";

export const DEFAULT_COMMERCIAL_WEIGHTS: CommercialWeights = {
  demandEvidence: 15,
  buyerCredibility: 10,
  buyerAuthority: 8,
  productMatch: 12,
  quantityValue: 8,
  buyerAccessibility: 8,
  supplierAvailability: 10,
  regulatoryFeasibility: 10,
  shippingFeasibility: 7,
  expectedMargin: 7,
  timeSensitivity: 5,
};

/** Demand-class → demand-evidence component value (fixed by design). */
export const DEMAND_EVIDENCE_VALUE: Record<DemandClass, number> = {
  confirmed: 1.0,
  publicly_announced: 0.75,
  inferred: 0.35,
  potential: 0.15,
};

/** Fit caps by demand class (hard rule). */
export const DEMAND_FIT_CAP: Record<DemandClass, number> = {
  confirmed: 100,
  publicly_announced: 100,
  inferred: 60,
  potential: 40,
};

/** Neutral score for components without evidence (never invent values). */
export const NEUTRAL = 0.3;

/** The ten evidence-driven components (demand evidence is derived). */
export type CommercialComponent =
  | "buyerCredibility" | "buyerAuthority" | "productMatch" | "quantityValue"
  | "buyerAccessibility" | "supplierAvailability" | "regulatoryFeasibility"
  | "shippingFeasibility" | "expectedMargin" | "timeSensitivity";

export interface CommercialScoreInput {
  demandClass: DemandClass;
  /** Each component: 0–1 when backed by evidence, null/omitted when not. */
  components: Partial<Record<CommercialComponent, number | null>>;
  /** Short per-component rationale recorded into scoreExplanation. */
  rationale?: Partial<Record<CommercialComponent | "demandEvidence", string>>;
}

export interface CommercialScoreResult {
  fit: number;           // 0–100, capped
  fitUncapped: number;
  cap: number;           // the cap that applied
  confidence: number;    // 0–1 evidence completeness
  explanation: {
    weights: CommercialWeights;
    components: Record<string, { value: number; weight: number; evidenced: boolean; rationale: string | null }>;
    cappedBy: DemandClass;
  };
}

const COMPONENT_KEYS: CommercialComponent[] = [
  "buyerCredibility", "buyerAuthority", "productMatch", "quantityValue",
  "buyerAccessibility", "supplierAvailability", "regulatoryFeasibility",
  "shippingFeasibility", "expectedMargin", "timeSensitivity",
];

export function computeCommercialScore(
  input: CommercialScoreInput,
  weights: CommercialWeights = DEFAULT_COMMERCIAL_WEIGHTS,
): CommercialScoreResult {
  const components: CommercialScoreResult["explanation"]["components"] = {};
  let fit = 0;
  let evidenced = 0;
  const TOTAL_COMPONENTS = COMPONENT_KEYS.length + 1; // + demand evidence

  // Demand evidence: always present (the class itself is the evidence state).
  const deValue = DEMAND_EVIDENCE_VALUE[input.demandClass];
  components.demandEvidence = {
    value: deValue, weight: weights.demandEvidence, evidenced: true,
    rationale: input.rationale?.demandEvidence ?? `demand class: ${input.demandClass}`,
  };
  fit += weights.demandEvidence * deValue;
  evidenced += 1;

  for (const key of COMPONENT_KEYS) {
    const raw = input.components[key];
    const hasEvidence = raw !== null && raw !== undefined;
    const value = hasEvidence ? Math.min(1, Math.max(0, raw)) : NEUTRAL;
    if (hasEvidence) evidenced += 1;
    components[key] = {
      value, weight: weights[key], evidenced: hasEvidence,
      rationale: input.rationale?.[key] ?? null,
    };
    fit += weights[key] * value;
  }

  const cap = DEMAND_FIT_CAP[input.demandClass];
  return {
    fit: Math.round(Math.min(fit, cap) * 10) / 10,
    fitUncapped: Math.round(fit * 10) / 10,
    cap,
    confidence: Math.round((evidenced / TOTAL_COMPONENTS) * 100) / 100,
    explanation: { weights, components, cappedBy: input.demandClass },
  };
}
