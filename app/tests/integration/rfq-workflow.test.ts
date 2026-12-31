/**
 * Manual RFQ capture and status workflow on in-memory SQLite.
 *
 * Recording an RFQ is human-entered demand evidence: an open early-stage
 * opportunity advances to rfq_received and demand becomes confirmed, exactly
 * like the automated RFQ reply path. Closed opportunities are never reopened,
 * later stages are never regressed, and status moves are forward-only.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import type { Brand, CommercialOpportunity } from "@/server/db/types";
import {
  createManualOpportunity,
  transitionStage,
} from "@/server/pipeline/opportunities";
import { createManualRfq, transitionRfqStatus } from "@/server/pipeline/rfqs";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";

let repo: SqliteRepository;
let soley: Brand;
let huanda: Brand;
let buyerCompanyId: string;

async function newOpportunity(): Promise<CommercialOpportunity> {
  return createManualOpportunity(repo, soley, {
    buyerCompanyId,
    nextAction: "Qualify the RFQ",
  });
}

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  const { soleyId, huandaId } = await seedBrands(repo);
  soley = (await repo.getBrand(soleyId))!;
  huanda = (await repo.getBrand(huandaId))!;
  const company = await repo.insertCompany({
    canonicalName: "rfq test buyer",
    displayName: "RFQ Test Buyer",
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
});

afterAll(() => repo.close());

describe("manual RFQ capture", () => {
  it("records the RFQ, advances an early open opportunity and confirms demand", async () => {
    const opportunity = await newOpportunity();
    expect(opportunity.stage).toBe("discovered");
    expect(opportunity.demandClass).toBe("potential");

    const rfq = await createManualRfq(
      repo,
      soley.id,
      opportunity.id,
      {
        reference: " RFQ-2027-001 ",
        specifications: "Material: ABS\nColour: white",
        quantities: "500 units",
        targetPrice: "1234.567",
        currency: "usd",
        responseDeadline: "2027-01-15",
      },
      null,
    );
    expect(rfq).toMatchObject({
      opportunityId: opportunity.id,
      brandId: soley.id,
      reference: "RFQ-2027-001",
      specifications: { requirements: "Material: ABS\nColour: white" },
      quantities: { quantities: "500 units" },
      targetPrice: 1234.57,
      currency: "USD",
      responseDeadline: "2027-01-15T12:00:00.000Z",
      sourceId: null,
      status: "received",
    });
    expect(rfq.receivedAt).toBeTruthy();

    const updated = await repo.getOpportunity(soley.id, opportunity.id);
    expect(updated).toMatchObject({
      stage: "rfq_received",
      demandClass: "confirmed",
    });
    expect(updated!.humanDecisionAt).toBeTruthy();

    const events = await repo.listOpportunityEvents(soley.id, opportunity.id);
    expect(events.some((e) => e.field === "rfq_created" && e.newValue?.includes("RFQ-2027-001"))).toBe(true);
    expect(events.some((e) => e.field === "stage" && e.newValue === "rfq_received")).toBe(true);
    const demandEvent = events.find((e) => e.field === "demand_class");
    expect(demandEvent?.newValue).toContain("confirmed");
    expect(demandEvent?.newValue).toContain(rfq.id);
  });

  it("never regresses a later-stage opportunity", async () => {
    const opportunity = await newOpportunity();
    await transitionStage(repo, soley.id, opportunity.id, "negotiation", null);
    const rfq = await createManualRfq(
      repo, soley.id, opportunity.id,
      { reference: "RFQ-AT-NEGOTIATION" },
      null,
    );
    expect(rfq.status).toBe("received");
    const updated = await repo.getOpportunity(soley.id, opportunity.id);
    expect(updated!.stage).toBe("negotiation");
    expect(updated!.demandClass).toBe("confirmed");
    const events = await repo.listOpportunityEvents(soley.id, opportunity.id);
    expect(events.filter((e) => e.field === "stage").map((e) => e.newValue)).toEqual(["negotiation"]);
  });

  it("refuses a new RFQ on a closed opportunity", async () => {
    const opportunity = await newOpportunity();
    await transitionStage(repo, soley.id, opportunity.id, "lost", null);
    await expect(createManualRfq(
      repo, soley.id, opportunity.id, { reference: "RFQ-CLOSED" }, null,
    )).rejects.toThrow("Closed opportunities cannot receive new RFQs.");
    expect(await repo.listRfqs(soley.id, opportunity.id)).toHaveLength(0);
  });

  it("validates inputs and writes nothing on failure", async () => {
    const opportunity = await newOpportunity();
    await expect(createManualRfq(
      repo, soley.id, opportunity.id, { targetPrice: "100" }, null,
    )).rejects.toThrow("Currency is required");
    await expect(createManualRfq(
      repo, soley.id, opportunity.id, { responseDeadline: "2027-02-30" }, null,
    )).rejects.toThrow("not a valid date");
    await expect(createManualRfq(
      repo, soley.id, opportunity.id, { reference: "x".repeat(161) }, null,
    )).rejects.toThrow("160 characters or fewer");
    expect(await repo.listRfqs(soley.id, opportunity.id)).toHaveLength(0);
    const unchanged = await repo.getOpportunity(soley.id, opportunity.id);
    expect(unchanged).toMatchObject({ stage: "discovered", demandClass: "potential" });
  });
});

describe("RFQ status workflow", () => {
  it("moves forward and logs each transition", async () => {
    const opportunity = await newOpportunity();
    const rfq = await createManualRfq(
      repo, soley.id, opportunity.id, { reference: "RFQ-STATUS" }, null,
    );
    const prep = await transitionRfqStatus(
      repo, soley.id, opportunity.id, rfq.id, "in_preparation", null,
    );
    expect(prep.status).toBe("in_preparation");
    const responded = await transitionRfqStatus(
      repo, soley.id, opportunity.id, rfq.id, "responded", null,
    );
    expect(responded.status).toBe("responded");
    const withdrawn = await transitionRfqStatus(
      repo, soley.id, opportunity.id, rfq.id, "withdrawn", null,
    );
    expect(withdrawn.status).toBe("withdrawn");

    const stored = (await repo.listRfqs(soley.id, opportunity.id))[0]!;
    expect(stored.status).toBe("withdrawn");
    const events = await repo.listOpportunityEvents(soley.id, opportunity.id);
    expect(events.filter((e) => e.field === "rfq_status").map((e) => e.newValue)).toEqual([
      "in_preparation", "responded", "withdrawn",
    ]);
  });

  it("rejects repeated, backwards, unknown and terminal transitions", async () => {
    const opportunity = await newOpportunity();
    const rfq = await createManualRfq(
      repo, soley.id, opportunity.id, { reference: "RFQ-TERMINAL" }, null,
    );
    await expect(transitionRfqStatus(
      repo, soley.id, opportunity.id, rfq.id, "received", null,
    )).rejects.toThrow("Cannot move RFQ");
    await expect(transitionRfqStatus(
      repo, soley.id, opportunity.id, rfq.id, "bogus", null,
    )).rejects.toThrow("Unknown RFQ status.");
    await transitionRfqStatus(repo, soley.id, opportunity.id, rfq.id, "expired", null);
    await expect(transitionRfqStatus(
      repo, soley.id, opportunity.id, rfq.id, "responded", null,
    )).rejects.toThrow("Cannot move RFQ");
  });

  it("brand-scopes lookup and mutation", async () => {
    const opportunity = await newOpportunity();
    const rfq = await createManualRfq(
      repo, soley.id, opportunity.id, { reference: "RFQ-BRAND" }, null,
    );
    await expect(createManualRfq(
      repo, huanda.id, opportunity.id, { reference: "RFQ-WRONG-BRAND" }, null,
    )).rejects.toThrow("Opportunity not found.");
    await expect(transitionRfqStatus(
      repo, huanda.id, opportunity.id, rfq.id, "responded", null,
    )).rejects.toThrow("Opportunity not found.");
    await repo.updateRfqStatus(huanda.id, rfq.id, "responded");
    const unchanged = (await repo.listRfqs(soley.id, opportunity.id))[0]!;
    expect(unchanged.status).toBe("received");
  });
});
