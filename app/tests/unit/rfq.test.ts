import { describe, expect, it } from "vitest";
import {
  RFQ_NEXT_STATUSES,
  RFQ_STATUS_LABELS,
  isRfqStatusValue,
} from "@/lib/rfq";
import { normalizeManualRfqInput } from "@/server/pipeline/rfqs";

describe("RFQ workflow constants", () => {
  it("labels every status and recognises valid values", () => {
    expect(Object.keys(RFQ_STATUS_LABELS).sort()).toEqual([
      "expired", "in_preparation", "received", "responded", "withdrawn",
    ]);
    expect(isRfqStatusValue("in_preparation")).toBe(true);
    expect(isRfqStatusValue("received")).toBe(true);
    expect(isRfqStatusValue("bogus")).toBe(false);
  });

  it("only permits forward transitions and keeps terminal states terminal", () => {
    expect(RFQ_NEXT_STATUSES.received).toEqual([
      "in_preparation", "responded", "expired", "withdrawn",
    ]);
    expect(RFQ_NEXT_STATUSES.in_preparation).toEqual(["responded", "expired", "withdrawn"]);
    expect(RFQ_NEXT_STATUSES.responded).toEqual(["expired", "withdrawn"]);
    expect(RFQ_NEXT_STATUSES.expired).toEqual([]);
    expect(RFQ_NEXT_STATUSES.withdrawn).toEqual([]);
    expect(RFQ_NEXT_STATUSES.received).not.toContain("received");
  });
});

describe("normalizeManualRfqInput", () => {
  it("normalises free-text blocks, price, currency and date deadline", () => {
    const out = normalizeManualRfqInput({
      reference: "  RFQ-2027-001 ",
      specifications: "  Material: ABS\nColour: white  ",
      quantities: "  500 units  ",
      targetPrice: "1234.567",
      currency: "usd",
      responseDeadline: "2027-01-15",
    });
    expect(out).toEqual({
      reference: "RFQ-2027-001",
      specifications: { requirements: "Material: ABS\nColour: white" },
      quantities: { quantities: "500 units" },
      targetPrice: 1234.57,
      currency: "USD",
      responseDeadline: "2027-01-15T12:00:00.000Z",
    });
  });

  it("treats blank optional fields as absent", () => {
    expect(normalizeManualRfqInput({})).toEqual({
      reference: null,
      specifications: {},
      quantities: {},
      targetPrice: null,
      currency: null,
      responseDeadline: null,
    });
    expect(normalizeManualRfqInput({
      reference: "   ", specifications: " ", quantities: "", targetPrice: "", currency: "", responseDeadline: "",
    })).toEqual({
      reference: null,
      specifications: {},
      quantities: {},
      targetPrice: null,
      currency: null,
      responseDeadline: null,
    });
  });

  it("rejects invalid prices, currency combinations, dates and oversized text", () => {
    expect(() => normalizeManualRfqInput({ targetPrice: "0" }))
      .toThrow("Target price must be a positive number.");
    expect(() => normalizeManualRfqInput({ targetPrice: "-5", currency: "USD" }))
      .toThrow("Target price must be a positive number.");
    expect(() => normalizeManualRfqInput({ targetPrice: "100" }))
      .toThrow("Currency is required");
    expect(() => normalizeManualRfqInput({ targetPrice: "100", currency: "US" }))
      .toThrow("Currency must be a 3-letter code");
    expect(() => normalizeManualRfqInput({ responseDeadline: "2027-02-30" }))
      .toThrow("not a valid date");
    expect(() => normalizeManualRfqInput({ responseDeadline: "15/01/2027" }))
      .toThrow("Response deadline must be a date");
    expect(() => normalizeManualRfqInput({ reference: "x".repeat(161) }))
      .toThrow("160 characters or fewer");
  });
});
