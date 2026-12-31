/**
 * Server-action coverage for the revenue-loop slice:
 * manual opportunity creation, opportunity detail updates, quotation drafts,
 * and quotation status changes. Uses the real action functions with an
 * in-memory SQLite repository and mocked auth/cache plumbing.
 */
import { afterAll, beforeEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";
process.env.SESSION_SECRET ||= "test-secret-0123456789abcdef";
process.env.AI_PROVIDER = "none";

let fakeUserId = "";
let fakeBrandId = "";
vi.mock("@/server/auth/session", () => ({
  getSessionUser: async () => ({ id: fakeUserId, email: "test@internal.example", name: "Test" }),
  getActiveBrandId: async () => fakeBrandId,
  signIn: vi.fn(),
  signOut: vi.fn(),
  setActiveBrandCookie: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

let repo: SqliteRepository;
let actions: typeof import("@/server/actions");
let soleyId = "";
let adminId = "";
let salesId = "";
let companyId = "";
let otherCompanyId = "";
let outsideCompanyId = "";
let sourceId = "";

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

async function newOpportunity(): Promise<string> {
  fakeUserId = adminId;
  const res = await actions.createManualOpportunityAction(
    { error: null },
    form({
      buyerCompanyId: companyId,
      demandClass: "potential",
      nextAction: "Qualify the requirement",
    }),
  );
  expect(res.error).toBeNull();
  expect(res.id).toBeTruthy();
  return res.id!;
}

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  ({ soleyId } = await seedBrands(repo));
  fakeBrandId = soleyId;
  adminId = await repo.createUser("admin@test.local", "Admin", "unused-hash");
  salesId = await repo.createUser("sales@test.local", "Sales", "unused-hash");
  await repo.addMembership(adminId, soleyId, "admin");
  await repo.addMembership(salesId, soleyId, "sales");
  fakeUserId = adminId;

  const company = await repo.insertCompany({
    canonicalName: "action test buyer",
    displayName: "Action Test Buyer",
    normalizedDomain: null,
    website: null,
    countryCode: "ZA",
    industry: null,
    description: null,
    buyerType: null,
    buyingSignal: null,
  });
  companyId = company.id;
  await repo.upsertBrandCompany({
    brandId: soleyId,
    companyId,
    status: "approved",
    fitScore: null,
    confidence: null,
    scoreExplanation: null,
    flags: [],
    notes: null,
  });

  const other = await repo.insertCompany({
    canonicalName: "unlinked action company",
    displayName: "Unlinked Action Company",
    normalizedDomain: null,
    website: null,
    countryCode: "ZA",
    industry: null,
    description: null,
    buyerType: null,
    buyingSignal: null,
  });
  otherCompanyId = other.id;
  await repo.upsertBrandCompany({
    brandId: soleyId,
    companyId: otherCompanyId,
    status: "approved",
    fitScore: null,
    confidence: null,
    scoreExplanation: null,
    flags: [],
    notes: null,
  });

  const outside = await repo.insertCompany({
    canonicalName: "outside workspace action company",
    displayName: "Outside Workspace Action Company",
    normalizedDomain: null,
    website: null,
    countryCode: "ZA",
    industry: null,
    description: null,
    buyerType: null,
    buyingSignal: null,
  });
  outsideCompanyId = outside.id;

  sourceId = (await repo.insertSource({
    provider: "manual",
    sourceUrl: "https://example.test/action-fixture",
    title: "Action fixture",
    sourceType: "manual",
    usageRights: null,
    jobId: null,
  })).id;
  actions = await import("@/server/actions");
});

beforeEach(() => {
  fakeUserId = adminId;
  fakeBrandId = soleyId;
});

afterAll(() => {
  repo.close();
});

describe("createManualOpportunityAction", () => {
  it("creates a manual opportunity for the active workspace", async () => {
    const res = await actions.createManualOpportunityAction(
      { error: null },
      form({
        buyerCompanyId: companyId,
        demandClass: "inferred",
        nextAction: "Confirm the specification",
      }),
    );
    expect(res.error).toBeNull();
    const opportunity = await repo.getOpportunity(soleyId, res.id!);
    expect(opportunity).toMatchObject({
      origin: "manual",
      stage: "discovered",
      demandClass: "inferred",
      nextAction: "Confirm the specification",
      buyerCompanyId: companyId,
    });
  });

  it("rejects a company outside the workspace and a read-only sales user", async () => {
    const before = (await repo.listOpportunities(soleyId, { limit: 500 })).total;
    const badCompany = await actions.createManualOpportunityAction(
      { error: null },
      form({ buyerCompanyId: outsideCompanyId, demandClass: "potential", nextAction: "" }),
    );
    expect(badCompany.error).toContain("not part of this workspace");

    fakeUserId = salesId;
    const asSales = await actions.createManualOpportunityAction(
      { error: null },
      form({ buyerCompanyId: companyId, demandClass: "potential", nextAction: "" }),
    );
    expect(asSales.error).toContain("read-only");
    expect((await repo.listOpportunities(soleyId, { limit: 500 })).total).toBe(before);
  });
});

describe("updateOpportunityDetailsAction", () => {
  it("updates value/basis/contact/next action and writes events", async () => {
    const opportunityId = await newOpportunity();
    const contact = await repo.createContact({
      brandId: soleyId,
      companyId,
      fullName: "Buyer Contact",
      role: null,
      department: null,
      profileUrl: null,
      email: "buyer@action.example",
      emailStatus: "found",
      emailSourceId: null,
      verificationProvider: null,
      verifiedAt: null,
      influence: null,
      confidence: null,
      sourceId,
      reviewStatus: "approved",
    });
    const res = await actions.updateOpportunityDetailsAction(
      { error: null },
      form({
        opportunityId,
        nextAction: "Call the buyer on Monday",
        estimatedValue: "1234.567",
        currency: "usd",
        valueBasis: "manual_estimate",
        primaryContactId: contact.id,
      }),
    );
    expect(res.error).toBeNull();
    const updated = await repo.getOpportunity(soleyId, opportunityId);
    expect(updated).toMatchObject({
      estimatedValue: 1234.57,
      currency: "USD",
      valueBasis: "manual_estimate",
      primaryContactId: contact.id,
      nextAction: "Call the buyer on Monday",
    });
    const events = await repo.listOpportunityEvents(soleyId, opportunityId);
    expect(events.some((e) => e.field === "estimated_value")).toBe(true);
    expect(events.some((e) => e.field === "next_action")).toBe(true);
  });

  it("validates value basis and rejects contacts outside the buyer company", async () => {
    const opportunityId = await newOpportunity();
    const noBasis = await actions.updateOpportunityDetailsAction(
      { error: null },
      form({
        opportunityId,
        nextAction: "",
        estimatedValue: "100",
        currency: "USD",
        valueBasis: "",
        primaryContactId: "",
      }),
    );
    expect(noBasis.error).toContain("value basis");

    const otherContact = await repo.createContact({
      brandId: soleyId,
      companyId: otherCompanyId,
      fullName: "Other Company Contact",
      role: null,
      department: null,
      profileUrl: null,
      email: "other@action.example",
      emailStatus: "found",
      emailSourceId: null,
      verificationProvider: null,
      verifiedAt: null,
      influence: null,
      confidence: null,
      sourceId,
      reviewStatus: "approved",
    });
    const wrongCompany = await actions.updateOpportunityDetailsAction(
      { error: null },
      form({
        opportunityId,
        nextAction: "",
        estimatedValue: "",
        currency: "",
        valueBasis: "",
        primaryContactId: otherContact.id,
      }),
    );
    expect(wrongCompany.error).toContain("buyer company");
    expect((await repo.getOpportunity(soleyId, opportunityId))!.estimatedValue).toBeNull();
  });

  it("can clear value, contact and next action", async () => {
    const opportunityId = await newOpportunity();
    await actions.updateOpportunityDetailsAction(
      { error: null },
      form({
        opportunityId, nextAction: "Do this", estimatedValue: "50", currency: "USD",
        valueBasis: "manual_estimate", primaryContactId: "",
      }),
    );
    const cleared = await actions.updateOpportunityDetailsAction(
      { error: null },
      form({
        opportunityId, nextAction: "", estimatedValue: "", currency: "",
        valueBasis: "", primaryContactId: "",
      }),
    );
    expect(cleared.error).toBeNull();
    expect(await repo.getOpportunity(soleyId, opportunityId)).toMatchObject({
      estimatedValue: null, valueBasis: null, currency: null, primaryContactId: null, nextAction: null,
    });
  });
});

describe("saveQuotationAction and setQuotationStatusAction", () => {
  const itemsJson = JSON.stringify([
    { description: "Borehole pump", quantity: 2, unitPrice: 125.5 },
    { description: "Pressure valve", quantity: 3, unitPrice: 33.335 },
  ]);

  it("creates, edits and advances a quotation through the actions", async () => {
    const opportunityId = await newOpportunity();
    const created = await actions.saveQuotationAction(
      { error: null },
      form({ opportunityId, itemsJson, currency: "usd", notes: "Net 30", rfqId: "" }),
    );
    expect(created.error).toBeNull();
    expect(created.quoteId).toBeTruthy();
    let quote = (await repo.listQuotations(soleyId, opportunityId))[0]!;
    expect(quote).toMatchObject({ status: "draft", totalAmount: 351.01, currency: "USD" });

    const edited = await actions.saveQuotationAction(
      { error: null },
      form({
        opportunityId,
        quotationId: created.quoteId!,
        itemsJson: JSON.stringify([{ description: "Revised package", quantity: 4, unitPrice: 10 }]),
        currency: "EUR",
        notes: "Revised",
        rfqId: "",
      }),
    );
    expect(edited).toMatchObject({ error: null, quoteId: created.quoteId });
    quote = (await repo.listQuotations(soleyId, opportunityId))[0]!;
    expect(quote).toMatchObject({ totalAmount: 40, currency: "EUR", notes: "Revised" });

    const submitted = await actions.setQuotationStatusAction(
      opportunityId, created.quoteId!, "submitted",
    );
    expect(submitted.error).toBeNull();
    quote = (await repo.listQuotations(soleyId, opportunityId))[0]!;
    expect(quote.status).toBe("submitted");
    expect(quote.submittedAt).toBeTruthy();

    const locked = await actions.saveQuotationAction(
      { error: null },
      form({ opportunityId, quotationId: created.quoteId!, itemsJson, currency: "USD", notes: "", rfqId: "" }),
    );
    expect(locked.error).toContain("Only draft quotations can be edited.");
  });

  it("rejects bad item input and invalid status transitions", async () => {
    const opportunityId = await newOpportunity();
    const badItems = await actions.saveQuotationAction(
      { error: null },
      form({ opportunityId, itemsJson: "[]", currency: "USD", notes: "", rfqId: "" }),
    );
    expect(badItems.error).toContain("at least one line item");
    expect(await repo.listQuotations(soleyId, opportunityId)).toHaveLength(0);

    const created = await actions.saveQuotationAction(
      { error: null },
      form({ opportunityId, itemsJson, currency: "USD", notes: "", rfqId: "" }),
    );
    const backward = await actions.setQuotationStatusAction(
      opportunityId, created.quoteId!, "accepted",
    );
    expect(backward.error).toContain("Cannot move quotation");
    const unknown = await actions.setQuotationStatusAction(
      opportunityId, created.quoteId!, "not-a-status",
    );
    expect(unknown.error).toContain("Unknown quotation status");
  });

  it("blocks sales users from saving or changing quotations", async () => {
    const opportunityId = await newOpportunity();
    const created = await actions.saveQuotationAction(
      { error: null },
      form({ opportunityId, itemsJson, currency: "USD", notes: "", rfqId: "" }),
    );
    fakeUserId = salesId;
    const save = await actions.saveQuotationAction(
      { error: null },
      form({ opportunityId, itemsJson, currency: "USD", notes: "", rfqId: "" }),
    );
    expect(save.error).toContain("read-only");
    const status = await actions.setQuotationStatusAction(
      opportunityId, created.quoteId!, "submitted",
    );
    expect(status.error).toContain("read-only");
  });
});

describe("RFQ actions", () => {
  it("records an RFQ and advances an early open opportunity to rfq_received", async () => {
    const opportunityId = await newOpportunity();
    const created = await actions.createRfqAction(
      { error: null },
      form({
        opportunityId,
        reference: "RFQ-ACT-1",
        specifications: "Material: ABS",
        quantities: "500 units",
        targetPrice: "1234.5",
        currency: "usd",
        responseDeadline: "2027-01-15",
      }),
    );
    expect(created.error).toBeNull();
    expect(created.id).toBeTruthy();
    const rfqs = await repo.listRfqs(soleyId, opportunityId);
    expect(rfqs).toHaveLength(1);
    expect(rfqs[0]).toMatchObject({
      reference: "RFQ-ACT-1",
      specifications: { requirements: "Material: ABS" },
      quantities: { quantities: "500 units" },
      targetPrice: 1234.5,
      currency: "USD",
      status: "received",
    });
    expect(await repo.getOpportunity(soleyId, opportunityId)).toMatchObject({
      stage: "rfq_received",
      demandClass: "confirmed",
    });
  });

  it("rejects invalid inputs and closed opportunities without writing an RFQ", async () => {
    const opportunityId = await newOpportunity();
    const missingCurrency = await actions.createRfqAction(
      { error: null },
      form({
        opportunityId, reference: "", specifications: "", quantities: "",
        targetPrice: "50", currency: "", responseDeadline: "",
      }),
    );
    expect(missingCurrency.error).toContain("Currency is required");
    const badDate = await actions.createRfqAction(
      { error: null },
      form({
        opportunityId, reference: "", specifications: "", quantities: "",
        targetPrice: "", currency: "", responseDeadline: "2027-02-30",
      }),
    );
    expect(badDate.error).toContain("not a valid date");
    expect(await repo.listRfqs(soleyId, opportunityId)).toHaveLength(0);

    await actions.transitionOpportunityStageAction(form({ opportunityId, stage: "lost" }));
    const closed = await actions.createRfqAction(
      { error: null },
      form({
        opportunityId, reference: "RFQ-CLOSED", specifications: "", quantities: "",
        targetPrice: "", currency: "", responseDeadline: "",
      }),
    );
    expect(closed.error).toContain("Closed opportunities cannot receive new RFQs.");
    expect(await repo.listRfqs(soleyId, opportunityId)).toHaveLength(0);
  });

  it("moves RFQ status forward and blocks sales users", async () => {
    const opportunityId = await newOpportunity();
    const created = await actions.createRfqAction(
      { error: null },
      form({
        opportunityId, reference: "RFQ-STATUS-ACT", specifications: "", quantities: "",
        targetPrice: "", currency: "", responseDeadline: "",
      }),
    );
    const moved = await actions.setRfqStatusAction(
      opportunityId, created.id!, "in_preparation",
    );
    expect(moved.error).toBeNull();
    expect((await repo.listRfqs(soleyId, opportunityId))[0]!.status).toBe("in_preparation");

    const backwards = await actions.setRfqStatusAction(
      opportunityId, created.id!, "received",
    );
    expect(backwards.error).toContain("Cannot move RFQ");
    const unknown = await actions.setRfqStatusAction(
      opportunityId, created.id!, "not-a-status",
    );
    expect(unknown.error).toContain("Unknown RFQ status");

    fakeUserId = salesId;
    const salesCreate = await actions.createRfqAction(
      { error: null },
      form({
        opportunityId, reference: "RFQ-SALES", specifications: "", quantities: "",
        targetPrice: "", currency: "", responseDeadline: "",
      }),
    );
    expect(salesCreate.error).toContain("read-only");
    const salesStatus = await actions.setRfqStatusAction(
      opportunityId, created.id!, "responded",
    );
    expect(salesStatus.error).toContain("read-only");
  });
});
