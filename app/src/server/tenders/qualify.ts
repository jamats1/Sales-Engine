/**
 * Opportunity qualification (Phase E "Intelligence and Qualification").
 *
 * Seven dimensions, each scored high | medium | low, or left NULL when the
 * underlying information is unknown — unknown is never artificially scored.
 * A live tender in an exact product category outranks generic news because
 * productRelevance comes from the keyword matcher and activePurchasing from
 * the tender's real lifecycle state.
 */
import type { Tender, TenderBrandRelevance } from "@/server/db/types";

export interface OpportunityAssessment {
  productRelevance: "low" | "medium" | "high" | null;
  activePurchasing: "low" | "medium" | "high" | null;
  deadline: "low" | "medium" | "high" | null;
  buyerIdentity: "low" | "medium" | "high" | null;
  geography: "low" | "medium" | "high" | null;
  supplierAccessibility: "low" | "medium" | "high" | null;
  commercialPotential: "low" | "medium" | "high" | null;
  /** Count of dimensions actually known (0–7); reported, never imputed. */
  knownDimensions: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function assessOpportunity(
  tender: Pick<Tender, "status" | "closingAt" | "publishedAt" | "estimatedValue" | "countryCode" | "procuringEntity" | "companyId" | "contactEmail" | "contactPhone" | "contactName" | "tenderUrl">,
  relevance: Pick<TenderBrandRelevance, "relevance"> | null,
  opts: { brandCountries?: string[]; now?: Date } = {},
): OpportunityAssessment {
  const now = opts.now ?? new Date();

  const productRelevance = relevance?.relevance ?? null;

  // Evidence of active purchasing: a published tender with a future closing
  // date is a live requirement; awarded/closed is historical.
  let activePurchasing: OpportunityAssessment["activePurchasing"] = null;
  if (tender.status === "published") {
    if (tender.closingAt) {
      const close = new Date(tender.closingAt).getTime();
      activePurchasing = close > now.getTime() ? "high" : "low"; // expired window
    } else {
      activePurchasing = "medium"; // published but no deadline published
    }
  } else if (tender.status === "awarded" || tender.status === "closed" || tender.status === "cancelled") {
    activePurchasing = "low";
  }

  // Deadline: urgency by time remaining.
  let deadline: OpportunityAssessment["deadline"] = null;
  if (tender.closingAt) {
    const days = (new Date(tender.closingAt).getTime() - now.getTime()) / DAY_MS;
    if (days < 0) deadline = "low";          // already closed
    else if (days <= 7) deadline = "high";   // act now
    else if (days <= 30) deadline = "medium";
    else deadline = "low";
  }

  // Buyer identity: known when the issuer is a named organization (always
  // true from a portal) — stronger when matched to an existing account.
  const buyerIdentity: OpportunityAssessment["buyerIdentity"] =
    !tender.procuringEntity || tender.procuringEntity.startsWith("Unknown") ? null
    : tender.companyId ? "high" : "medium";

  // Geography: in-brand footprint beats adjacent.
  let geography: OpportunityAssessment["geography"] = null;
  if (tender.countryCode) {
    geography = opts.brandCountries?.includes(tender.countryCode) ? "high" : "medium";
  }

  // Supplier accessibility: can we actually reach the buyer? Published
  // contact details or an official URL raise this.
  let supplierAccessibility: OpportunityAssessment["supplierAccessibility"] = null;
  const hasContact = !!(tender.contactEmail || tender.contactPhone || tender.contactName);
  if (hasContact && tender.tenderUrl) supplierAccessibility = "high";
  else if (hasContact || tender.tenderUrl) supplierAccessibility = "medium";
  else supplierAccessibility = "low";

  // Commercial potential: only from published value; otherwise unknown.
  let commercialPotential: OpportunityAssessment["commercialPotential"] = null;
  if (tender.estimatedValue != null) {
    commercialPotential = tender.estimatedValue >= 1_000_000 ? "high"
      : tender.estimatedValue >= 100_000 ? "medium" : "low";
  }

  const dims = [productRelevance, activePurchasing, deadline, buyerIdentity, geography, supplierAccessibility, commercialPotential];
  return {
    productRelevance, activePurchasing, deadline, buyerIdentity, geography,
    supplierAccessibility, commercialPotential,
    knownDimensions: dims.filter((d) => d !== null).length,
  };
}
