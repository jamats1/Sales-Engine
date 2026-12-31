import { describe, expect, it } from "vitest";
import {
  QUOTATION_NEXT_STATUSES,
  QUOTATION_STATUS_LABELS,
  lineAmount,
  quotationPayload,
  quotationTotal,
  readQuotationLineItems,
  roundMoney,
} from "@/lib/quotation";

describe("quotation money helpers", () => {
  it("rounds to cents without floating-point drift", () => {
    expect(roundMoney(499.975)).toBe(499.98);
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
  });

  it("computes line amounts from quantity and unit price", () => {
    expect(lineAmount(2, 125.5)).toBe(251);
    expect(lineAmount(3, 33.335)).toBe(100.01);
  });

  it("totals rounded line amounts", () => {
    const payload = quotationPayload([
      { description: "Pump", quantity: 2, unitPrice: 125.5, amount: 251 },
      { description: "Valve", quantity: 3, unitPrice: 33.335, amount: 100.01 },
    ]);
    const items = readQuotationLineItems(payload);
    expect(items.map((i) => i.amount)).toEqual([251, 100.01]);
    expect(quotationTotal(items)).toBe(351.01);
  });

  it("recomputes a tampered or stale stored amount", () => {
    const items = readQuotationLineItems({
      schemaVersion: 1,
      lineItems: [
        { description: "Widget", quantity: 4, unitPrice: 12.5, amount: 999999 },
      ],
    });
    expect(items).toHaveLength(1);
    expect(items[0]!.amount).toBe(50);
    expect(quotationPayload(items).lineItems).toEqual([
      { description: "Widget", quantity: 4, unitPrice: 12.5, amount: 50 },
    ]);
  });

  it("tolerates legacy or malformed stored items without throwing", () => {
    expect(readQuotationLineItems({})).toEqual([]);
    expect(readQuotationLineItems(null)).toEqual([]);
    expect(readQuotationLineItems({
      lineItems: [
        null,
        { description: "", quantity: 1, unitPrice: 2 },
        { description: "Okay", quantity: "x", unitPrice: 2 },
        { description: "Partly", quantity: 1, unitPrice: 2 },
      ],
    })).toEqual([
      { description: "Partly", quantity: 1, unitPrice: 2, amount: 2 },
    ]);
  });
});

describe("quotation status workflow", () => {
  it("labels every status", () => {
    expect(Object.keys(QUOTATION_STATUS_LABELS).sort()).toEqual([
      "accepted", "draft", "expired", "rejected", "submitted", "under_negotiation",
    ]);
  });

  it("only permits forward transitions and keeps terminal states terminal", () => {
    expect(QUOTATION_NEXT_STATUSES.draft).toEqual(["submitted", "rejected", "expired"]);
    expect(QUOTATION_NEXT_STATUSES.submitted).toContain("accepted");
    expect(QUOTATION_NEXT_STATUSES.under_negotiation).toContain("accepted");
    expect(QUOTATION_NEXT_STATUSES.accepted).toEqual([]);
    expect(QUOTATION_NEXT_STATUSES.rejected).toEqual([]);
    expect(QUOTATION_NEXT_STATUSES.expired).toEqual([]);
  });
});
