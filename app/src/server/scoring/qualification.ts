import type {
  NewQualificationScore, ScoreExplanation,
} from "@/server/db/types";

/**
 * Six-dimension qualification model (Phase C, Master Brief §9).
 *
 * fit-1.1.0 stays the deterministic engine; this module maps its five
 * internal dimensions onto the six qualification dimensions WITHOUT
 * inventing anything:
 *
 *   fit-1.1.0 dimension(s)            → qualification dimension
 *   industry + buyerRole + geography  → icpFit
 *   sourcing                          → productRelevance
 *   signal (explicit keywords only)   → buyingIntent   (documented signals, NOT active purchasing)
 *   —                                 → contactQuality (null until Stage 4 provides contacts)
 *   confidence (evidence strength)    → evidenceConfidence
 *   —                                 → commercialPotential (null until deal data exists)
 *
 * composite = the gated fit-1.1.0 total (buyer-relevance gate intact);
 * explanations.missingDimensions records which dimensions are null so the
 * composite never disguises them.
 */

export const QUALIFICATION_MODEL_DETERMINISTIC = "fit-1.1.0";

export interface QualificationDimensions {
  icpFit: number | null;
  productRelevance: number | null;
  buyingIntent: number | null;
  contactQuality: number | null;
  evidenceConfidence: number | null;
  commercialPotential: number | null;
}

export const DIMENSION_KEYS = [
  "icpFit", "productRelevance", "buyingIntent",
  "contactQuality", "evidenceConfidence", "commercialPotential",
] as const;

export type DimensionKey = (typeof DIMENSION_KEYS)[number];

/** Validate a dimension value: integer 0–100 or null. Throws otherwise. */
export function validateDimension(value: number | null, name: string): void {
  if (value === null) return;
  if (!Number.isInteger(value) || value < 0 || value > 100) {
    throw new Error(`${name} must be an integer between 0 and 100 or null (not assessed), got ${value}`);
  }
}

export function validateQualificationDimensions(dims: QualificationDimensions): void {
  for (const key of DIMENSION_KEYS) validateDimension(dims[key], key);
}

/**
 * Composite from present dimensions only (equal weight). Returns null when
 * every dimension is null — a composite must never disguise a fully
 * unassessed record.
 */
export function computeComposite(dims: QualificationDimensions): number | null {
  const present = DIMENSION_KEYS.map((k) => dims[k]).filter((v): v is number => v != null);
  if (present.length === 0) return null;
  return Math.round(present.reduce((a, b) => a + b, 0) / present.length);
}

export function missingDimensions(dims: QualificationDimensions): DimensionKey[] {
  return DIMENSION_KEYS.filter((k) => dims[k] == null);
}

/** Scale awarded/weight to 0–100; null when the weight is 0 (dimension disabled). */
function scale(awarded: number, weight: number): number | null {
  if (!weight || weight <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((awarded / weight) * 100)));
}

export interface MappedQualification {
  dimensions: QualificationDimensions;
  composite: number | null;
  explanations: Record<string, unknown>;
  model: string;
  scoringVersion: string;
}

/**
 * Map a stored fit-1.1.0 ScoreExplanation into the six-dimension model.
 * Deterministic: same explanation in → same qualification out.
 */
export function mapFitScoreToQualification(expl: ScoreExplanation): MappedQualification {
  const find = (d: string) => expl.breakdown.find((b) => b.dimension === d);
  const industry = find("industry");
  const buyerRole = find("buyerRole");
  const sourcing = find("sourcing");
  const signal = find("signal");
  const geography = find("geography");

  const icpAwarded = (industry?.awarded ?? 0) + (buyerRole?.awarded ?? 0) + (geography?.awarded ?? 0);
  const icpWeight = (industry?.weight ?? 0) + (buyerRole?.weight ?? 0) + (geography?.weight ?? 0);

  const dimensions: QualificationDimensions = {
    icpFit: scale(icpAwarded, icpWeight),
    productRelevance: sourcing ? scale(sourcing.awarded, sourcing.weight) : null,
    // Explicit signal keywords only — documented evidence of intent keywords,
    // not a claim that the company is actively purchasing.
    buyingIntent: signal ? scale(signal.awarded, signal.weight) : null,
    contactQuality: null,       // Stage 4 will supply this; unknown stays null
    evidenceConfidence: Math.round(Math.max(0, Math.min(100, expl.confidence))),
    commercialPotential: null,  // requires deal data; never inferred from size/fame
  };

  return {
    dimensions,
    // The gated total IS the composite; the gate's cap reasons are preserved.
    composite: Math.round(Math.max(0, Math.min(100, expl.total))),
    explanations: {
      mappedFrom: expl.scoringVersion,
      breakdown: expl.breakdown,
      gate: expl.gate ?? null,
      missingDimensions: missingDimensions(dimensions),
      notes: [
        "icpFit ← industry + buyerRole + geography",
        "productRelevance ← sourcing",
        "buyingIntent ← explicit signal keywords only (not evidence of active purchasing)",
        "contactQuality / commercialPotential not yet assessed",
      ],
    },
    model: QUALIFICATION_MODEL_DETERMINISTIC,
    scoringVersion: expl.scoringVersion,
  };
}

/** Build a repository-ready row for a mapped qualification. */
export function toNewQualificationScore(
  brandId: string,
  companyId: string,
  mapped: MappedQualification,
  icpSegmentId: string | null = null,
): NewQualificationScore {
  return {
    brandId, companyId, icpSegmentId,
    icpFit: mapped.dimensions.icpFit,
    productRelevance: mapped.dimensions.productRelevance,
    buyingIntent: mapped.dimensions.buyingIntent,
    contactQuality: mapped.dimensions.contactQuality,
    evidenceConfidence: mapped.dimensions.evidenceConfidence,
    commercialPotential: mapped.dimensions.commercialPotential,
    composite: mapped.composite,
    explanations: mapped.explanations,
    model: mapped.model,
    scoringVersion: mapped.scoringVersion,
  };
}
