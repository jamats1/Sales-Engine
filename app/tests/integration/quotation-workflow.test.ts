/**
 * Revenue-loop quotation workflow on in-memory SQLite:
 *  - drafts are created with server-computed totals and logged events
 *  - only drafts are editable; submitted/terminal quotations are immutable
 *  - RFQ links and all reads/writes stay inside the opportunity's brand
 *  - forward-only status transitions with a recorded submitted timestamp
 *  - primary-contact clearing and next-action updates stay event-logged
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import type { Brand, CommercialOpportunity } from "@/server/db/types";
import {
  createManualOpportunity,
  setNextAction,
  setPrimaryContact,
} from "@/server/pipeline/opportunities";
import {
  createQuotationDraft,
  transitionQuotationStatus,
  updateQuotationDraft,
} from "@/server/pipeline/quotations";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";

let repo: SqliteRepository;
let soley: Brand;
let huanda: Brand;
let buyerCompanyId: string;
let sourceId: string;

async function makeOpportunity(brand: Brand = soley): Promise<CommercialOpportunity> {
  return createManualOpportunity(repo, brand, {
    buyerCompanyId,
    nextAction: "Research the buyer's requirement",
  });
}

function twoItems() {
  return [
    { description: "Borehole pump", quantity: 2, unitPrice: 125.5, amount: 0 },
    { description: "Pressure valve", quantity: 3, unitPrice: 33.335, amount: 0 },
  ];
}

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  const { soleyId, huandaId } = await seedBrands(repo);
  soley = (await repo.getBrand(soleyId))!;
  huanda = (await repo.getBrand(huandaId))!;
  const company = await repo.insertCompany({
    canonicalName: "quotation test buyer",
    displayName: "Quotation Test Buyer",
    normalizedDomain: null,
    website: null,
    countryCode: "ZA",
    industry: null,
    description: null,
    buyerType: null,
    buyingSignal: null,
  });
  buyerCompanyId = company.id;
  await repo.upsertBrandCompany({
    brandId: soley.id,
    companyId: buyerCompanyId,
    status: "approved",
    fitScore: null,
    confidence: null,
    scoreExplanation: null,
    flags: [],
    notes: null,
  });
  const source = await repo.insertSource({
    provider: "manual",
    sourceUrl: "https://example.test/quotation-workflow",
    title: "Quotation workflow fixture",
    sourceType: "manual",
    usageRights: null,
    jobId: null,
  });
  sourceId = source.id;
});

afterAll(() => repo.close());

describe("draft creation and editing", () => {
  it("creates a draft with server-computed totals and an event", async () => {
    const opportunity = await makeOpportunity();
    const quote = await createQuotationDraft(
      repo,
      soley.id,
      opportunity.id,
      {
        items: twoItems(),
        currency: "usd",
        notes: "Validity: 30 days",
      },
      null,
    );
    expect(quote.status).toBe("draft");
    expect(quote.currency).toBe("USD");
    expect(quote.totalAmount).toBe(351.01);
    expect(quote.notes).toBe("Validity: 30 days");
    const items = quote.items.lineItems as { amount: number }[];
    expect(items.map((i) => i.amount)).toEqual([251, 100.01]);

    const listed = await repo.listQuotations(soley.id, opportunity.id);
    expect(listed.map((q) => q.id)).toEqual([quote.id]);
    const events = await repo.listOpportunityEvents(soley.id, opportunity.id);
    expect(events.some((e) => e.field === "quotation_created" && e.newValue?.includes("draft"))).toBe(true);
  });

  it("updates a draft, recomputes totals, and logs the change", async () => {
    const opportunity = await makeOpportunity();
    const quote = await createQuotationDraft(
      repo, soley.id, opportunity.id,
      { items: twoItems(), currency: "USD" },
      null,
    );
    const updated = await updateQuotationDraft(
      repo, soley.id, opportunity.id, quote.id,
      {
        items: [{ description: "Revised pump package", quantity: 5, unitPrice: 10, amount: 0 }],
        currency: "EUR",
        notes: "Revised after call",
      },
      null,
    );
    expect(updated.totalAmount).toBe(50);
    expect(updated.currency).toBe("EUR");
    expect(updated.notes).toBe("Revised after call");
    const events = await repo.listOpportunityEvents(soley.id, opportunity.id);
    expect(events.some((e) => e.field === "quotation_updated")).toBe(true);
  });

  it("rejects edits once a quotation has left draft", async () => {
    const opportunity = await makeOpportunity();
    const quote = await createQuotationDraft(
      repo, soley.id, opportunity.id,
      { items: twoItems(), currency: "USD" },
      null,
    );
    await transitionQuotationStatus(repo, soley.id, opportunity.id, quote.id, "submitted", null);
    await expect(updateQuotationDraft(
      repo, soley.id, opportunity.id, quote.id,
      { items: twoItems(), currency: "USD" },
      null,
    )).rejects.toThrow("Only draft quotations can be edited.");
  });

  it("rejects invalid line items and currencies before writing", async () => {
    const opportunity = await makeOpportunity();
    await expect(createQuotationDraft(
      repo, soley.id, opportunity.id,
      { items: [{ description: "", quantity: 1, unitPrice: 1, amount: 0 }], currency: "USD" },
      null,
    )).rejects.toThrow("Each line item needs a description.");
    await expect(createQuotationDraft(
      repo, soley.id, opportunity.id,
      { items: [{ description: "Pump", quantity: 0, unitPrice: 1, amount: 0 }], currency: "USD" },
      null,
    )).rejects.toThrow("Quantity must be greater than 0.");
    await expect(createQuotationDraft(
      repo, soley.id, opportunity.id,
      { items: twoItems(), currency: "US" },
      null,
    )).rejects.toThrow("Currency must be a 3-letter code");
    expect(await repo.listQuotations(soley.id, opportunity.id)).toHaveLength(0);
  });
});

describe("quotation status workflow", () => {
  it("moves forward and records submitted_at once", async () => {
    const opportunity = await makeOpportunity();
    const quote = await createQuotationDraft(
      repo, soley.id, opportunity.id,
      { items: twoItems(), currency: "USD" },
      null,
    );
    const submitted = await transitionQuotationStatus(
      repo, soley.id, opportunity.id, quote.id, "submitted", null,
    );
    expect(submitted.status).toBe("submitted");
    expect(submitted.submittedAt).toBeTruthy();
    const storedSubmittedAt = submitted.submittedAt;

    const negotiating = await transitionQuotationStatus(
      repo, soley.id, opportunity.id, quote.id, "under_negotiation", null,
    );
    expect(negotiating.status).toBe("under_negotiation");
    const accepted = await transitionQuotationStatus(
      repo, soley.id, opportunity.id, quote.id, "accepted", null,
    );
    expect(accepted.status).toBe("accepted");
    expect(accepted.submittedAt).toBe(storedSubmittedAt);

    const events = await repo.listOpportunityEvents(soley.id, opportunity.id);
    expect(events.filter((e) => e.field === "quotation_status").map((e) => e.newValue)).toEqual([
      "submitted", "under_negotiation", "accepted",
    ]);
  });

  it("rejects backwards, repeated, unknown, and post-terminal transitions", async () => {
    const opportunity = await makeOpportunity();
    const quote = await createQuotationDraft(
      repo, soley.id, opportunity.id,
      { items: twoItems(), currency: "USD" },
      null,
    );
    await expect(transitionQuotationStatus(
      repo, soley.id, opportunity.id, quote.id, "accepted", null,
    )).rejects.toThrow("Cannot move quotation");
    await transitionQuotationStatus(repo, soley.id, opportunity.id, quote.id, "rejected", null);
    await expect(transitionQuotationStatus(
      repo, soley.id, opportunity.id, quote.id, "submitted", null,
    )).rejects.toThrow("Cannot move quotation");
    await expect(transitionQuotationStatus(
      repo, soley.id, opportunity.id, quote.id, "bogus", null,
    )).rejects.toThrow("Unknown quotation status.");
  });
});

describe("RFQ links and brand isolation", () => {
  it("accepts an RFQ from the same opportunity and rejects a foreign one", async () => {
    const opportunity = await makeOpportunity();
    const rfq = await repo.createRfq({
      opportunityId: opportunity.id,
      brandId: soley.id,
      reference: "RFQ-QUOTE-1",
      specifications: {},
      quantities: {},
      targetPrice: null,
      currency: "USD",
      responseDeadline: null,
      sourceId: null,
    });
    const linked = await createQuotationDraft(
      repo, soley.id, opportunity.id,
      { items: twoItems(), currency: "USD", rfqId: rfq.id },
      null,
    );
    expect(linked.rfqId).toBe(rfq.id);

    const other = await makeOpportunity();
    const otherRfq = await repo.createRfq({
      opportunityId: other.id,
      brandId: soley.id,
      reference: "RFQ-OTHER",
      specifications: {},
      quantities: {},
      targetPrice: null,
      currency: "USD",
      responseDeadline: null,
      sourceId: null,
    });
    await expect(createQuotationDraft(
      repo, soley.id, opportunity.id,
      { items: twoItems(), currency: "USD", rfqId: otherRfq.id },
      null,
    )).rejects.toThrow("Selected RFQ does not belong to this opportunity.");
    await expect(createQuotationDraft(
      repo, soley.id, opportunity.id,
      { items: twoItems(), currency: "USD", rfqId: "00000000-0000-0000-0000-000000000000" },
      null,
    )).rejects.toThrow("Selected RFQ does not belong to this opportunity.");
  });

  it("never exposes or mutates a quotation through another brand", async () => {
    const opportunity = await makeOpportunity();
    const quote = await createQuotationDraft(
      repo, soley.id, opportunity.id,
      { items: twoItems(), currency: "USD" },
      null,
    );
    await expect(createQuotationDraft(
      repo, huanda.id, opportunity.id,
      { items: twoItems(), currency: "USD" },
      null,
    )).rejects.toThrow("Opportunity not found.");
    await expect(transitionQuotationStatus(
      repo, huanda.id, opportunity.id, quote.id, "submitted", null,
    )).rejects.toThrow("Opportunity not found.");
    expect(await repo.updateQuotation(huanda.id, quote.id, { notes: "hijacked" })).toBeNull();
    const unchanged = await repo.listQuotations(soley.id, opportunity.id);
    expect(unchanged[0]!.notes).toBeNull();
  });
});

describe("opportunity detail helpers", () => {
  it("sets and clears primary contact with events", async () => {
    const opportunity = await makeOpportunity();
    const contact = await repo.createContact({
      brandId: soley.id,
      companyId: buyerCompanyId,
      fullName: "Quotation Buyer",
      role: null,
      department: null,
      profileUrl: null,
      email: "buyer@quotation.example",
      emailStatus: "found",
      emailSourceId: null,
      verificationProvider: null,
      verifiedAt: null,
      influence: null,
      confidence: null,
      sourceId,
      reviewStatus: "approved",
    });
    const set = await setPrimaryContact(repo, soley.id, opportunity.id, contact.id, null);
    expect(set.primaryContactId).toBe(contact.id);
    const cleared = await setPrimaryContact(repo, soley.id, opportunity.id, null, null);
    expect(cleared.primaryContactId).toBeNull();
    const events = await repo.listOpportunityEvents(soley.id, opportunity.id);
    expect(events.filter((e) => e.field === "primary_contact").map((e) => e.newValue)).toEqual([
      contact.id, null,
    ]);
  });

  it("updates next action and logs only real changes", async () => {
    const opportunity = await makeOpportunity();
    await setNextAction(repo, soley.id, opportunity.id, "Send catalogue", null);
    const before = await repo.listOpportunityEvents(soley.id, opportunity.id);
    await setNextAction(repo, soley.id, opportunity.id, "Send catalogue", null);
    const after = await repo.listOpportunityEvents(soley.id, opportunity.id);
    expect(after.length).toBe(before.length);
    expect(after.some((e) => e.field === "next_action" && e.newValue === "Send catalogue")).toBe(true);
  });
});
