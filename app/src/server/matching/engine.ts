/**
 * Supplier matching engine (Stage 3d, design v2 §8/§13).
 *
 * Deterministic multi-factor scoring of manufacturer capabilities against
 * a product requirement. Rules:
 *  - Candidates are pre-filtered to the requirement's product category —
 *    capability outside the category is never matched.
 *  - Six weighted factors (certs 20, capacity 15, MOQ 15, lead time 15,
 *    shipping 15, price 20). Unevidenced factors score a NEUTRAL 0.3 and
 *    are marked unevidenced in the explanation — nothing is invented.
 *  - Price position is only stated when BOTH sides carry a price.
 *  - Re-scoring NEVER overwrites the human review status (driver contract).
 *  - $0 spend, no providers, no AI calls.
 */

import type {
  Brand, ManufacturerAttributes, ManufacturerCapability, PricePosition,
  ProductRequirement, Repository, SupplierMatch,
} from "@/server/db/types";

export const MATCH_WEIGHTS = {
  certifications: 20, capacity: 15, moq: 15,
  leadTime: 15, shipping: 15, price: 20,
} as const;

const NEUTRAL = 0.3;

export interface FactorResult {
  value: number;        // 0–1
  weight: number;
  evidenced: boolean;
  note: string;
}

export interface MatchScoreResult {
  score: number;        // 0–100
  pricePosition: PricePosition;
  qualityNotes: string | null;
  complianceNotes: string | null;
  deliveryNotes: string | null;
  explanation: { factors: Record<string, FactorResult> };
}

/** Days between two ISO date strings (target - now-ish); null if unknown. */
function daysUntil(dateIso: string | null, fromIso?: string): number | null {
  if (!dateIso) return null;
  const t = Date.parse(dateIso);
  const f = fromIso ? Date.parse(fromIso) : Date.now();
  if (Number.isNaN(t)) return null;
  return Math.round((t - f) / 86400000);
}

/** Certifications the requirement explicitly names in its specifications. */
function requiredCerts(requirement: ProductRequirement): string[] {
  const raw = requirement.specifications?.certifications;
  if (Array.isArray(raw)) return raw.map(String).map((s) => s.toLowerCase());
  if (typeof raw === "string") return raw.split(/[|,;]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return [];
}

export function scoreMatch(
  requirement: ProductRequirement,
  capability: ManufacturerCapability,
  opts?: { buyerCountryCode?: string | null; nowIso?: string },
): MatchScoreResult {
  const a: ManufacturerAttributes = capability.attributes ?? {};
  const factors: Record<string, FactorResult> = {};
  const buyerCountry = opts?.buyerCountryCode?.toUpperCase() ?? null;

  // ── certifications ────────────────────────────────────────────────────
  const certs = (a.certifications ?? []).map((c) => c.toLowerCase());
  const needed = requiredCerts(requirement);
  if (needed.length) {
    const hit = needed.filter((n) => certs.some((c) => c.includes(n) || n.includes(c)));
    factors.certifications = {
      value: hit.length / needed.length, weight: MATCH_WEIGHTS.certifications,
      evidenced: true,
      note: `requires ${needed.join(", ")}; manufacturer evidences ${certs.join(", ") || "none"} → ${hit.length}/${needed.length}`,
    };
  } else if (certs.length) {
    factors.certifications = {
      value: 0.7, weight: MATCH_WEIGHTS.certifications, evidenced: true,
      note: `no certifications specified in requirement; manufacturer evidences ${certs.join(", ")}`,
    };
  } else {
    factors.certifications = {
      value: NEUTRAL, weight: MATCH_WEIGHTS.certifications, evidenced: false,
      note: "no certification evidence",
    };
  }

  // ── capacity vs quantity ──────────────────────────────────────────────
  if (requirement.quantity !== null && a.monthlyCapacity != null) {
    const ratio = a.monthlyCapacity / Math.max(1, requirement.quantity);
    factors.capacity = {
      value: Math.min(1, ratio / 2), weight: MATCH_WEIGHTS.capacity, evidenced: true,
      note: `monthly capacity ${a.monthlyCapacity} vs required ${requirement.quantity}`,
    };
  } else {
    factors.capacity = {
      value: NEUTRAL, weight: MATCH_WEIGHTS.capacity, evidenced: false,
      note: requirement.quantity === null ? "requirement quantity not published" : "manufacturer capacity not published",
    };
  }

  // ── MOQ fit ───────────────────────────────────────────────────────────
  if (requirement.quantity !== null && a.moq != null) {
    const fits = a.moq <= requirement.quantity;
    factors.moq = {
      value: fits ? 1 : 0.1, weight: MATCH_WEIGHTS.moq, evidenced: true,
      note: fits
        ? `MOQ ${a.moq} within required ${requirement.quantity}`
        : `MOQ ${a.moq} exceeds required ${requirement.quantity}`,
    };
  } else {
    factors.moq = {
      value: NEUTRAL, weight: MATCH_WEIGHTS.moq, evidenced: false,
      note: "MOQ or quantity not published",
    };
  }

  // ── lead time vs delivery date ────────────────────────────────────────
  const days = daysUntil(requirement.targetDeliveryDate, opts?.nowIso);
  if (days !== null && a.leadTimeDays != null) {
    const slack = days - a.leadTimeDays;
    factors.leadTime = {
      value: slack >= 14 ? 1 : slack >= 0 ? 0.6 : 0.1,
      weight: MATCH_WEIGHTS.leadTime, evidenced: true,
      note: `lead time ${a.leadTimeDays}d vs ${days}d available`,
    };
  } else {
    factors.leadTime = {
      value: NEUTRAL, weight: MATCH_WEIGHTS.leadTime, evidenced: false,
      note: "lead time or delivery date not published",
    };
  }

  // ── shipping / geography ──────────────────────────────────────────────
  const exportCountries = (a.exportCountries ?? []).map((c) => c.toUpperCase());
  const shipping = a.shippingOptions ?? [];
  if (buyerCountry && exportCountries.includes(buyerCountry)) {
    factors.shipping = {
      value: 1, weight: MATCH_WEIGHTS.shipping, evidenced: true,
      note: `already exports to ${buyerCountry}`,
    };
  } else if (shipping.length) {
    factors.shipping = {
      value: 0.6, weight: MATCH_WEIGHTS.shipping, evidenced: true,
      note: `shipping options evidenced (${shipping.join(", ")}) but no export history to ${buyerCountry ?? "buyer country"}`,
    };
  } else {
    factors.shipping = {
      value: NEUTRAL, weight: MATCH_WEIGHTS.shipping, evidenced: false,
      note: "no shipping evidence",
    };
  }

  // ── price position (only when BOTH sides carry a price) ───────────────
  let pricePosition: PricePosition = "unknown";
  if (requirement.targetPrice !== null && a.priceIndication != null && a.priceIndication > 0) {
    const ratio = a.priceIndication / requirement.targetPrice;
    pricePosition = ratio <= 0.95 ? "below_target" : ratio <= 1.05 ? "at_target" : "above_target";
    factors.price = {
      value: ratio <= 0.95 ? 1 : ratio <= 1.05 ? 0.7 : Math.max(0, 1.6 - ratio),
      weight: MATCH_WEIGHTS.price, evidenced: true,
      note: `indication ${a.priceIndication} vs target ${requirement.targetPrice} (${pricePosition})`,
    };
  } else {
    factors.price = {
      value: NEUTRAL, weight: MATCH_WEIGHTS.price, evidenced: false,
      note: "price comparison impossible — target or indication not published",
    };
  }

  const score = Math.round(
    Object.values(factors).reduce((sum, f) => sum + f.weight * f.value, 0) * 10,
  ) / 10;

  const unevidenced = Object.entries(factors).filter(([, f]) => !f.evidenced).map(([k]) => k);
  return {
    score,
    pricePosition,
    qualityNotes: factors.certifications!.note,
    complianceNotes: factors.certifications!.evidenced ? null : "no certification evidence on file",
    deliveryNotes: factors.leadTime!.evidenced ? factors.leadTime!.note : null,
    explanation: {
      factors,
      ...(unevidenced.length ? { unevidencedFactors: unevidenced } : {}),
    } as unknown as { factors: Record<string, FactorResult> },
  };
}

export interface GenerateSummary {
  requirementId: string;
  evaluated: number;
  created: number;
  updated: number;
  matches: SupplierMatch[];
}

/** Score every evidenced manufacturer in the requirement's category for
 *  one brand. Rerun-safe; human review status preserved. */
export async function generateMatchesForRequirement(
  repo: Repository,
  brand: Brand,
  requirementId: string,
  opts?: { nowIso?: string },
): Promise<GenerateSummary> {
  const reqs = await repo.listProductRequirements({ limit: 1000 });
  const requirement = reqs.find((r) => r.id === requirementId);
  if (!requirement) throw new Error(`requirement not found: ${requirementId}`);

  const candidates = await repo.listManufacturerCapabilities({
    categorySlug: requirement.categorySlug,
  });
  // Buyer country sharpens the shipping factor; null-safe when unknown.
  let buyerCountry: string | null = null;
  try {
    buyerCountry = (await repo.getCompanyDetail(brand.id, requirement.buyerCompanyId))
      ?.countryCode ?? null;
  } catch { /* buyer not linked to this brand — score without it */ }

  let created = 0;
  let updated = 0;
  const matches: SupplierMatch[] = [];
  for (const cap of candidates) {
    const result = scoreMatch(requirement, cap, {
      buyerCountryCode: buyerCountry,
      nowIso: opts?.nowIso,
    });
    const { match, created: wasCreated } = await repo.upsertSupplierMatch({
      requirementId: requirement.id,
      manufacturerCompanyId: cap.companyId,
      brandId: brand.id,
      matchScore: result.score,
      matchExplanation: result.explanation as unknown as Record<string, unknown>,
      pricePosition: result.pricePosition,
      qualityNotes: result.qualityNotes,
      complianceNotes: result.complianceNotes,
      deliveryNotes: result.deliveryNotes,
    });
    if (wasCreated) created += 1; else updated += 1;
    matches.push(match);
  }
  return { requirementId, evaluated: candidates.length, created, updated, matches };
}
