/**
 * Supplier-registration opportunity → brand relevance matching (Phase F Block 2).
 *
 * Field strength mirrors the Phase E tender matcher, adapted to the
 * registration domain (there is no tender title/description — the closest
 * signals are the supplier category and commodity codes):
 *
 *  - high   → strong keyword in the supplier CATEGORY (the portal registers
 *             suppliers of exactly what the brand sells)
 *  - medium → strong keyword only in commodity codes, or strong keyword only
 *             in institution/portal text, or category match + modifier
 *  - low    → 2+ modifier hits with no strong keyword (generic registration
 *             portals worth a human look)
 *  - null   → no match: NOT relevant to this brand
 *
 * The matcher is deterministic: same input, same output, no AI, no guessing.
 */

import type { SupplierRegistrationOpportunity } from "@/server/db/types";
import type { RegistrationBrandProfile } from "./brand-profiles";

export interface RegistrationMatch {
  matchedCategories: string[];
  matchedKeywords: string[];
  relevance: "low" | "medium" | "high" | null;
  explanation: string | null;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Word-boundary, case-insensitive phrase matcher. */
function matches(text: string, phrase: string): boolean {
  return new RegExp(`\\b${escapeRegExp(phrase)}\\b`, "i").test(text);
}

export function matchRegistrationOpportunity(
  opportunity: Pick<SupplierRegistrationOpportunity,
    "supplierCategory" | "commodityCodes" | "institution" | "portalName">,
  profile: RegistrationBrandProfile,
): RegistrationMatch {
  const categoryText = (opportunity.supplierCategory ?? "").toLowerCase();
  const commodityText = opportunity.commodityCodes.join(" ").toLowerCase();
  const contextText = `${opportunity.institution} ${opportunity.portalName ?? ""}`.toLowerCase();

  const matchedCategories: string[] = [];
  const matchedKeywords: string[] = [];
  let categoryHits = 0;
  let commodityHits = 0;
  let contextHits = 0;

  for (const [label, keywords] of Object.entries(profile.categories)) {
    for (const kw of keywords) {
      const inCategory = matches(categoryText, kw);
      const inCommodity = !inCategory && matches(commodityText, kw);
      const inContext = !inCategory && !inCommodity && matches(contextText, kw);
      if (inCategory) categoryHits++;
      if (inCommodity) commodityHits++;
      if (inContext) contextHits++;
      if (inCategory || inCommodity || inContext) {
        if (!matchedCategories.includes(label)) matchedCategories.push(label);
        matchedKeywords.push(
          inCategory ? `${kw} (category)` : inCommodity ? `${kw} (commodity)` : `${kw} (context)`,
        );
      }
    }
  }

  const modifierHits = profile.modifiers.filter(
    (m) => matches(categoryText, m) || matches(commodityText, m) || matches(contextText, m),
  );

  let relevance: RegistrationMatch["relevance"] = null;
  if (categoryHits > 0) relevance = "high";
  else if (commodityHits > 0 || contextHits > 0) relevance = "medium";
  else if (modifierHits.length >= 2) relevance = "low";

  if (relevance === null) {
    return { matchedCategories: [], matchedKeywords: [], relevance: null, explanation: null };
  }
  const explanation =
    `Matched ${matchedCategories.join(", ")} via ` +
    `${matchedKeywords.slice(0, 6).join(", ")}${matchedKeywords.length > 6 ? "…" : ""}` +
    (modifierHits.length ? `; registration signals: ${modifierHits.slice(0, 3).join(", ")}` : "");
  return { matchedCategories, matchedKeywords, relevance, explanation };
}
