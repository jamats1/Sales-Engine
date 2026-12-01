/**
 * Stage 3b integration tests (in-memory SQLite):
 *  - two acquisition routes → one pipeline (route A contract_driven, route B independent)
 *  - one opportunity per brand per requirement (rerun dedupe)
 *  - demand integrity: award values never flow into estimated_value;
 *    estimated_value requires value_basis (service + DB CHECK);
 *    'confirmed' requires an RFQ or sourced statement
 *  - human-gated stage transitions: humanDecisionAt + event log
 *  - composite-FK cross-brand rejection (raw SQL): events, RFQs, quotations
 *  - scoring persisted with caps
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import {
  createManualOpportunity, createOpportunityForRequirement, rescoreOpportunity,
  setDemandClass, setEstimatedValue, setPrimaryContact, transitionStage,
  closeOpportunityWon, pickQuotationForPrefill,
  PipelineError,
} from "@/server/pipeline/opportunities";
import { ingestAwardNotice } from "@/server/awards/ingest";
import type { Brand, ProductRequirement } from "@/server/db/types";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";

let repo: SqliteRepository;
let soley: Brand;
let huanda: Brand;
let sourceId: string;
let routeARequirement: ProductRequirement;
let routeBRequirement: ProductRequirement;

function rawDb() {
  return (repo as unknown as { db: { prepare: (s: string) => { run: (...a: unknown[]) => unknown } } }).db;
}

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  const ids = await seedBrands(repo);
  soley = (await repo.getBrand(ids.soleyId))!;
  huanda = (await repo.getBrand(ids.huandaId))!;
  const src = await repo.insertSource({
    provider: "manual", sourceUrl: "https://example.com/pipe", title: "pipe source",
    sourceType: "award_notice", usageRights: null, jobId: null,
  });
  sourceId = src.id;

  // Route A fixture: an award with a resolved winner → requirement linked to the lot.
  const awardResult = await ingestAwardNotice(repo, {
    portal: "etenders_za", portalAwardId: "PIPE-AWD-1",
    title: "Pump Supply Contract", institution: "Rand Water", countryCode: "ZA",
    totalValue: 9000000, currency: "ZAR",
    sourceId,
    lots: [{ lotNumber: "1", winnerNameRaw: "PipeTest Pumps (Pty) Ltd", lotValue: 9000000, currency: "ZAR" }],
  });
  const lot = awardResult.lots[0]!.lot;
  const { requirement: reqA } = await repo.upsertProductRequirement({
    identityKey: "pipe-req-a", buyerCompanyId: lot.winnerCompanyId!,
    awardLotId: lot.id, categorySlug: "industrial-machinery",
    description: "Borehole pumps for the Rand Water contract",
    specifications: {}, quantity: null, unit: null, targetPrice: null,
    currency: null, targetDeliveryDate: null,
    demandClass: "publicly_announced", sourceId,
  });
  routeARequirement = reqA;

  // Route B fixture: an independent distributor requirement (no award).
  const distributor = await repo.insertCompany({
    canonicalName: "pipetest distributors", displayName: "PipeTest Distributors",
    normalizedDomain: null, website: null, countryCode: "ZW", industry: null,
    description: null, buyerType: null, buyingSignal: null,
  });
  const { requirement: reqB } = await repo.upsertProductRequirement({
    identityKey: "pipe-req-b", buyerCompanyId: distributor.id,
    awardLotId: null, categorySlug: "industrial-machinery",
    description: "Standing quarterly pump restocking",
    specifications: {}, quantity: null, unit: null, targetPrice: null,
    currency: null, targetDeliveryDate: null,
    demandClass: "inferred", sourceId,
  });
  routeBRequirement = reqB;
});

afterAll(() => repo.close());

describe("two routes, one pipeline", () => {
  it("route A: award-linked requirement → contract_driven, value stays null", async () => {
    const { opportunity, created } = await createOpportunityForRequirement(repo, soley, routeARequirement);
    expect(created).toBe(true);
    expect(opportunity.origin).toBe("contract_driven");
    expect(opportunity.awardLotId).toBe(routeARequirement.awardLotId);
    expect(opportunity.stage).toBe("discovered");
    expect(opportunity.demandClass).toBe("publicly_announced");
    // §6 guard: the R9m contract/lot value must NOT appear anywhere
    expect(opportunity.estimatedValue).toBeNull();
    expect(opportunity.valueBasis).toBeNull();
    expect(opportunity.estimatedQuantity).toBeNull();
  });

  it("route B: independent requirement → independent_demand, same row shape", async () => {
    const { opportunity, created } = await createOpportunityForRequirement(repo, soley, routeBRequirement);
    expect(created).toBe(true);
    expect(opportunity.origin).toBe("independent_demand");
    expect(opportunity.awardLotId).toBeNull();
    expect(opportunity.stage).toBe("discovered");
    expect(opportunity.demandClass).toBe("inferred");
    expect(opportunity.estimatedValue).toBeNull();
  });

  it("rerun dedupes: one opportunity per brand per requirement", async () => {
    const again = await createOpportunityForRequirement(repo, soley, routeARequirement);
    expect(again.created).toBe(false);
    // The OTHER brand can pursue the same requirement independently
    const huandaOpp = await createOpportunityForRequirement(repo, huanda, routeARequirement);
    expect(huandaOpp.created).toBe(true);
    const list = await repo.listOpportunities(soley.id, {});
    expect(list.items.filter((o) => o.requirementId === routeARequirement.id)).toHaveLength(1);
  });

  it("manual opportunities work without a requirement", async () => {
    const company = await repo.insertCompany({
      canonicalName: "pipetest manual lead", displayName: "Manual Lead Co",
      normalizedDomain: null, website: null, countryCode: "ZA", industry: null,
      description: null, buyerType: null, buyingSignal: null,
    });
    const opp = await createManualOpportunity(repo, soley, { buyerCompanyId: company.id });
    expect(opp.origin).toBe("manual");
    expect(opp.requirementId).toBeNull();
    await expect(
      createManualOpportunity(repo, soley, { buyerCompanyId: company.id, origin: "contract_driven" }),
    ).rejects.toThrow(PipelineError);
  });
});

describe("demand integrity", () => {
  it("estimated_value requires value_basis (service)", async () => {
    const { opportunity } = await createOpportunityForRequirement(repo, soley, routeARequirement);
    await expect(
      setEstimatedValue(repo, soley.id, opportunity.id, 500000, null, "ZAR", null),
    ).rejects.toThrow(PipelineError);
    const ok = await setEstimatedValue(repo, soley.id, opportunity.id, 500000, "manual_estimate", "ZAR", null);
    expect(ok.estimatedValue).toBe(500000);
    expect(ok.valueBasis).toBe("manual_estimate");
  });

  it("estimated_value without basis is rejected by the DB CHECK too", async () => {
    const { opportunity } = await createOpportunityForRequirement(repo, soley, routeARequirement);
    expect(() =>
      rawDb().prepare(
        "UPDATE commercial_opportunities SET estimated_value = 100, value_basis = NULL WHERE id = ?",
      ).run(opportunity.id),
    ).toThrow(); // co_value_needs_basis
  });

  it("'confirmed' requires an RFQ or sourced buyer statement", async () => {
    const { opportunity } = await createOpportunityForRequirement(repo, soley, routeBRequirement);
    await expect(
      setDemandClass(repo, soley.id, opportunity.id, "confirmed", { reason: "we think so" }, null),
    ).rejects.toThrow(PipelineError);

    // With a real RFQ row it succeeds and logs an event
    const rfq = await repo.createRfq({
      opportunityId: opportunity.id, brandId: soley.id,
      reference: "RFQ-2026-44", specifications: {}, quantities: { pumps: 12 },
      targetPrice: null, currency: null, responseDeadline: null, sourceId,
    });
    const updated = await setDemandClass(
      repo, soley.id, opportunity.id, "confirmed",
      { rfqId: rfq.id, reason: "RFQ received from buyer" }, null,
    );
    expect(updated.demandClass).toBe("confirmed");
    const events = await repo.listOpportunityEvents(soley.id, opportunity.id);
    expect(events.some((e) => e.field === "demand_class" && e.newValue!.includes("confirmed"))).toBe(true);
  });
});

describe("human-gated workflow", () => {
  it("stage transitions set human_decision_at and log events", async () => {
    const { opportunity } = await createOpportunityForRequirement(repo, soley, routeARequirement);
    const moved = await transitionStage(repo, soley.id, opportunity.id, "researching", null);
    expect(moved.stage).toBe("researching");
    expect(moved.humanDecisionAt).toBeTruthy();
    const events = await repo.listOpportunityEvents(soley.id, opportunity.id);
    const stageEvent = events.find((e) => e.field === "stage");
    expect(stageEvent?.oldValue).toBe("discovered");
    expect(stageEvent?.newValue).toBe("researching");
    // No-op transition does not duplicate events
    const before = events.length;
    await transitionStage(repo, soley.id, opportunity.id, "researching", null);
    expect((await repo.listOpportunityEvents(soley.id, opportunity.id)).length).toBe(before);
  });

  it("primary contact must belong to the same brand (service-level guard)", async () => {
    const { opportunity } = await createOpportunityForRequirement(repo, huanda, routeARequirement);
    // A contact that exists only under Soley
    const soleyContact = (await repo.listContacts(soley.id, { limit: 1, offset: 0 })).items[0];
    if (soleyContact) {
      await expect(
        setPrimaryContact(repo, huanda.id, opportunity.id, soleyContact.id, null),
      ).rejects.toThrow(PipelineError);
    }
    // A Huanda contact works (brand link required by the contacts composite FK)
    await repo.upsertBrandCompany({
      brandId: huanda.id, companyId: opportunity.buyerCompanyId, status: "new",
      fitScore: null, confidence: null, scoreExplanation: null, flags: [], notes: null,
    });
    const contact = await repo.createContact({
      brandId: huanda.id, companyId: opportunity.buyerCompanyId, fullName: "Pipe Contact",
      role: null, department: null, profileUrl: null, email: "pipe.contact@example.test",
      emailStatus: "found", emailSourceId: null, verificationProvider: null,
      verifiedAt: null, influence: null, confidence: null,
      sourceId, reviewStatus: "pending",
    });
    const updated = await setPrimaryContact(repo, huanda.id, opportunity.id, contact.id, null);
    expect(updated.primaryContactId).toBe(contact.id);
  });
});

describe("composite-FK brand isolation (raw SQL, database level)", () => {
  it("rejects cross-brand opportunity events, RFQs and quotations", async () => {
    const { opportunity } = await createOpportunityForRequirement(repo, soley, routeBRequirement);
    // Event: Brand A opportunity + Brand B brand_id
    expect(() =>
      rawDb().prepare(
        "INSERT INTO opportunity_events (id, opportunity_id, brand_id, field) VALUES ('x1', ?, ?, 'stage')",
      ).run(opportunity.id, huanda.id),
    ).toThrow();
    // RFQ: same violation
    expect(() =>
      rawDb().prepare(
        "INSERT INTO rfqs (id, opportunity_id, brand_id) VALUES ('x2', ?, ?)",
      ).run(opportunity.id, huanda.id),
    ).toThrow();
    // Quotation → RFQ cross-brand: RFQ belongs to Soley, quotation claims Huanda
    const rfq = await repo.createRfq({
      opportunityId: opportunity.id, brandId: soley.id, reference: "X",
      specifications: {}, quantities: {}, targetPrice: null, currency: null,
      responseDeadline: null, sourceId: null,
    });
    expect(() =>
      rawDb().prepare(
        "INSERT INTO quotations (id, opportunity_id, rfq_id, brand_id) VALUES ('x3', ?, ?, ?)",
      ).run(opportunity.id, rfq.id, huanda.id),
    ).toThrow();
  });
});

describe("scoring persistence with caps", () => {
  it("potential demand caps the persisted fit at 40; confidence separate", async () => {
    const manual = await createManualOpportunity(repo, soley, {
      buyerCompanyId: routeBRequirement.buyerCompanyId, demandClass: "potential",
    });
    const { opportunity, score } = await rescoreOpportunity(repo, soley, manual.id, {
      components: {
        buyerCredibility: 1, buyerAuthority: 1, productMatch: 1, quantityValue: 1,
        buyerAccessibility: 1, supplierAvailability: 1, regulatoryFeasibility: 1,
        shippingFeasibility: 1, expectedMargin: 1, timeSensitivity: 1,
      },
    });
    // 85 points of fully-evidenced components + 15 × 0.15 demand evidence
    expect(score.fitUncapped).toBe(87.3);
    expect(score.fit).toBe(40);
    expect(opportunity.commercialFit).toBe(40);
    expect(opportunity.confidence).toBe(1); // all evidenced — separate from fit
    expect(opportunity.scoreExplanation.cappedBy).toBe("potential");
  });
});

describe("orders schema", () => {
  it("rejects a non-positive value", async () => {
    const { opportunity } = await createOpportunityForRequirement(repo, soley, routeARequirement);
    expect(() => rawDb().prepare(
      `INSERT INTO orders (id, brand_id, opportunity_id, value, currency) VALUES (?, ?, ?, 0, 'USD')`,
    ).run("test-order-1", soley.id, opportunity.id)).toThrow();
  });

  it("rejects a second order for the same opportunity", async () => {
    const opportunity = await createManualOpportunity(repo, soley, { buyerCompanyId: routeARequirement.buyerCompanyId });
    rawDb().prepare(
      `INSERT INTO orders (id, brand_id, opportunity_id, value, currency) VALUES (?, ?, ?, 100, 'USD')`,
    ).run("test-order-2", soley.id, opportunity.id);
    expect(() => rawDb().prepare(
      `INSERT INTO orders (id, brand_id, opportunity_id, value, currency) VALUES (?, ?, ?, 200, 'USD')`,
    ).run("test-order-3", soley.id, opportunity.id)).toThrow();
  });
});

describe("orders repository", () => {
  it("creates and fetches an order by opportunity", async () => {
    const opportunity = await createManualOpportunity(repo, soley, { buyerCompanyId: routeARequirement.buyerCompanyId });
    const order = await repo.createOrder({
      brandId: soley.id, opportunityId: opportunity.id,
      value: 1500, currency: "USD", notes: "first sale",
    });
    expect(order.value).toBe(1500);
    const fetched = await repo.getOrderByOpportunity(soley.id, opportunity.id);
    expect(fetched?.id).toBe(order.id);
  });

  it("returns null when no order exists for the opportunity", async () => {
    const { opportunity } = await createOpportunityForRequirement(repo, soley, routeBRequirement);
    expect(await repo.getOrderByOpportunity(soley.id, opportunity.id)).toBeNull();
  });

  it("sums order value per currency, scoped to the brand", async () => {
    const soleyOpp = await createManualOpportunity(repo, soley, { buyerCompanyId: routeARequirement.buyerCompanyId });
    const { opportunity: huandaOpp } = await createOpportunityForRequirement(repo, huanda, routeBRequirement);
    await repo.createOrder({ brandId: soley.id, opportunityId: soleyOpp.id, value: 1000, currency: "EUR", notes: null });
    await repo.createOrder({ brandId: huanda.id, opportunityId: huandaOpp.id, value: 99999, currency: "ZAR", notes: null });
    const soleyTotals = await repo.sumOrderValueByBrand(soley.id);
    expect(soleyTotals).toContainEqual({ currency: "EUR", total: 1000 });
    expect(soleyTotals.find((t) => t.currency === "ZAR")).toBeUndefined();
  });
});

describe("closeOpportunityWon", () => {
  it("rejects a non-positive or non-finite value", async () => {
    const { opportunity } = await createOpportunityForRequirement(repo, soley, routeARequirement);
    await expect(closeOpportunityWon(repo, soley.id, opportunity.id, 0, "USD", null, null))
      .rejects.toThrow(PipelineError);
    await expect(closeOpportunityWon(repo, soley.id, opportunity.id, Number.NaN, "USD", null, null))
      .rejects.toThrow(PipelineError);
    await expect(closeOpportunityWon(repo, soley.id, opportunity.id, Number.POSITIVE_INFINITY, "USD", null, null))
      .rejects.toThrow(PipelineError);
  });

  it("creates exactly one order and transitions the opportunity to won", async () => {
    const { opportunity } = await createOpportunityForRequirement(repo, soley, routeARequirement);
    const { opportunity: updated, order } = await closeOpportunityWon(repo, soley.id, opportunity.id, 2500, "USD", "closed via phone", null);
    expect(updated.stage).toBe("won");
    expect(order.value).toBe(2500);
    expect(await repo.getOrderByOpportunity(soley.id, opportunity.id)).not.toBeNull();
  });

  it("rejects a cross-brand opportunity id", async () => {
    const { opportunity } = await createOpportunityForRequirement(repo, soley, routeARequirement);
    await expect(closeOpportunityWon(repo, huanda.id, opportunity.id, 1000, "USD", null, null))
      .rejects.toThrow(PipelineError);
  });

  it("is idempotent: a second call with a different value keeps the first order's value", async () => {
    const { opportunity } = await createOpportunityForRequirement(repo, soley, routeBRequirement);
    const first = await closeOpportunityWon(repo, soley.id, opportunity.id, 500, "USD", null, null);
    const second = await closeOpportunityWon(repo, soley.id, opportunity.id, 9999, "USD", null, null);
    expect(second.order.id).toBe(first.order.id);
    expect(second.order.value).toBe(500);
  });
});

describe("pickQuotationForPrefill", () => {
  const base = { id: "q", opportunityId: "o", rfqId: null, brandId: "b", items: {}, currency: "USD", submittedAt: null, notes: null, createdAt: "", updatedAt: "" };
  it("returns null when there are no quotations", () => {
    expect(pickQuotationForPrefill([])).toBeNull();
  });
  it("returns null when the only accepted quotation has a null amount", () => {
    expect(pickQuotationForPrefill([{ ...base, totalAmount: null, status: "accepted" }])).toBeNull();
  });
  it("skips draft/rejected and returns the accepted one with a usable amount", () => {
    const draft = { ...base, id: "q1", totalAmount: 100, status: "draft" as const };
    const accepted = { ...base, id: "q2", totalAmount: 200, status: "accepted" as const };
    expect(pickQuotationForPrefill([draft, accepted])?.id).toBe("q2");
  });
});
