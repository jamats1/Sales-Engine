/**
 * Quotation line-item helpers shared by the builder UI and the server.
 *
 * Stored in `quotations.items` as:
 *   { schemaVersion: 1, lineItems: [{ description, quantity, unitPrice, amount }] }
 *
 * Amounts are always recomputed from quantity × unit price rather than trusted
 * from the client or from stored JSON.
 */

export type QuotationStatusValue =
  | "draft" | "submitted" | "under_negotiation" | "accepted" | "rejected" | "expired";

export interface QuotationLineItem {
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

export const QUOTATION_STATUS_LABELS: Record<QuotationStatusValue, string> = {
  draft: "Draft",
  submitted: "Submitted",
  under_negotiation: "Under negotiation",
  accepted: "Accepted",
  rejected: "Rejected",
  expired: "Expired",
};

/** Allowed forward-only status moves. Accepted, rejected and expired are terminal. */
export const QUOTATION_NEXT_STATUSES: Record<QuotationStatusValue, QuotationStatusValue[]> = {
  draft: ["submitted", "rejected", "expired"],
  submitted: ["under_negotiation", "accepted", "rejected", "expired"],
  under_negotiation: ["accepted", "rejected", "expired"],
  accepted: [],
  rejected: [],
  expired: [],
};

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function lineAmount(quantity: number, unitPrice: number): number {
  return roundMoney(quantity * unitPrice);
}

export function quotationTotal(items: Pick<QuotationLineItem, "amount">[]): number {
  return roundMoney(items.reduce((sum, item) => sum + item.amount, 0));
}

export function quotationPayload(items: QuotationLineItem[]): Record<string, unknown> {
  return {
    schemaVersion: 1,
    lineItems: items.map((item) => ({
      description: item.description,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      amount: lineAmount(item.quantity, item.unitPrice),
    })),
  };
}

/** Read line items from stored quotation JSON. Unknown/legacy shapes yield []. */
export function readQuotationLineItems(
  stored: Record<string, unknown> | null | undefined,
): QuotationLineItem[] {
  const raw = stored?.lineItems;
  if (!Array.isArray(raw)) return [];
  const items: QuotationLineItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>;
    const description = typeof e.description === "string" ? e.description.trim() : "";
    const quantity = Number(e.quantity);
    const unitPrice = Number(e.unitPrice);
    if (!description || !Number.isFinite(quantity) || !Number.isFinite(unitPrice)) continue;
    items.push({
      description,
      quantity,
      unitPrice,
      amount: lineAmount(quantity, unitPrice),
    });
  }
  return items;
}
