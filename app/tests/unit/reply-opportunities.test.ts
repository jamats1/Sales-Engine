/**
 * createOrAdvanceOpportunityFromReply - "don't stop the sales workflow at
 * a positive email reply" (the user's own master brief, independently
 * confirmed by the Pipeline page's own prior empty-state copy, which
 * admitted opportunities were only ever created from product requirements
 * or vendor-registration programmes - never a real conversation).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { createOrAdvanceOpportunityFromReply } from "@/server/pipeline/opportunities";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";

let repo: SqliteRepository;
let soleyId: string;

async function makeCompany(name: string) {
  return repo.insertCompany({
    canonicalName: name.toLowerCase() + " " + Math.random(), displayName: name,
    normalizedDomain: null, website: null, countryCode: "KE",
    industry: "Machinery", description: null, buyerType: null, buyingSignal: null,
  });
}

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  ({ soleyId } = await seedBrands(repo));
});

afterAll(() => {
  setRepositoryForTesting(null);
  repo?.close();
});

describe("createOrAdvanceOpportunityFromReply", () => {
  it("returns null for a non-qualifying classification - creates nothing", async () => {
    const company = await makeCompany("Not Interested Co");
    const result = await createOrAdvanceOpportunityFromReply(repo, soleyId, {
      buyerCompanyId: company.id, primaryContactId: null,
      classification: "not_interested", messageId: "msg-1", receivedAt: new Date().toISOString(),
    });
    expect(result).toBeNull();
    const { items } = await repo.listOpportunities(soleyId, { buyerCompanyId: company.id });
    expect(items.length).toBe(0);
  });

  it("creates a new opportunity for a first qualifying reply (positive_interest -> qualified)", async () => {
    const company = await makeCompany("First Interest Co");
    const result = await createOrAdvanceOpportunityFromReply(repo, soleyId, {
      buyerCompanyId: company.id, primaryContactId: null,
      classification: "positive_interest", messageId: "msg-2", receivedAt: new Date().toISOString(),
    });
    expect(result?.created).toBe(true);
    expect(result?.opportunity.origin).toBe("email_reply");
    expect(result?.opportunity.stage).toBe("qualified");
    expect(result?.opportunity.demandClass).toBe("inferred");
    expect(result?.opportunity.nextAction).toContain("interest");
    expect(result?.rfqCreated).toBe(false);
  });

  it("an 'rfq' classification creates the opportunity AND a real Rfq row, with unknown fields left null", async () => {
    const company = await makeCompany("RFQ Co");
    const result = await createOrAdvanceOpportunityFromReply(repo, soleyId, {
      buyerCompanyId: company.id, primaryContactId: null,
      classification: "rfq", messageId: "msg-3", receivedAt: new Date().toISOString(),
    });
    expect(result?.opportunity.stage).toBe("rfq_received");
    expect(result?.opportunity.demandClass).toBe("confirmed"); // a real RFQ IS confirmed demand
    expect(result?.rfqCreated).toBe(true);

    const rfqs = await repo.listRfqs(soleyId, result!.opportunity.id);
    expect(rfqs.length).toBe(1);
    expect(rfqs[0]!.targetPrice).toBeNull(); // never invented from free text
    expect(rfqs[0]!.specifications).toEqual({});
    expect(rfqs[0]!.quantities).toEqual({});
  });

  it("a second qualifying reply from the SAME buyer advances the existing opportunity instead of duplicating it", async () => {
    const company = await makeCompany("Advancing Co");
    const first = await createOrAdvanceOpportunityFromReply(repo, soleyId, {
      buyerCompanyId: company.id, primaryContactId: null,
      classification: "positive_interest", messageId: "msg-4a", receivedAt: new Date().toISOString(),
    });
    const second = await createOrAdvanceOpportunityFromReply(repo, soleyId, {
      buyerCompanyId: company.id, primaryContactId: null,
      classification: "rfq", messageId: "msg-4b", receivedAt: new Date().toISOString(),
    });
    expect(second?.created).toBe(false);
    expect(second?.opportunity.id).toBe(first?.opportunity.id); // same row, not a new one
    expect(second?.opportunity.stage).toBe("rfq_received"); // advanced from qualified

    const { items } = await repo.listOpportunities(soleyId, { buyerCompanyId: company.id });
    expect(items.length).toBe(1); // still only one opportunity for this buyer
  });

  it("a weaker classification after a stronger one never regresses the stage backward", async () => {
    const company = await makeCompany("No Regression Co");
    await createOrAdvanceOpportunityFromReply(repo, soleyId, {
      buyerCompanyId: company.id, primaryContactId: null,
      classification: "negotiation", messageId: "msg-5a", receivedAt: new Date().toISOString(),
    });
    const after = await createOrAdvanceOpportunityFromReply(repo, soleyId, {
      buyerCompanyId: company.id, primaryContactId: null,
      classification: "catalogue_request", messageId: "msg-5b", receivedAt: new Date().toISOString(),
    });
    expect(after?.opportunity.stage).toBe("negotiation"); // NOT demoted to "qualified"
  });

  it("a repeat 'rfq' reply for an opportunity that already has one never creates a second Rfq row", async () => {
    const company = await makeCompany("Repeat RFQ Co");
    const first = await createOrAdvanceOpportunityFromReply(repo, soleyId, {
      buyerCompanyId: company.id, primaryContactId: null,
      classification: "rfq", messageId: "msg-6a", receivedAt: new Date().toISOString(),
    });
    const second = await createOrAdvanceOpportunityFromReply(repo, soleyId, {
      buyerCompanyId: company.id, primaryContactId: null,
      classification: "rfq", messageId: "msg-6b", receivedAt: new Date().toISOString(),
    });
    expect(second?.rfqCreated).toBe(false);
    const rfqs = await repo.listRfqs(soleyId, first!.opportunity.id);
    expect(rfqs.length).toBe(1);
  });

  it("a reply after a prior deal was already won or lost starts a genuinely NEW opportunity, not a reopened one", async () => {
    const company = await makeCompany("Repeat Customer Co");
    const first = await createOrAdvanceOpportunityFromReply(repo, soleyId, {
      buyerCompanyId: company.id, primaryContactId: null,
      classification: "rfq", messageId: "msg-7a", receivedAt: new Date().toISOString(),
    });
    await repo.updateOpportunity(soleyId, first!.opportunity.id, { stage: "won" });

    const second = await createOrAdvanceOpportunityFromReply(repo, soleyId, {
      buyerCompanyId: company.id, primaryContactId: null,
      classification: "positive_interest", messageId: "msg-7b", receivedAt: new Date().toISOString(),
    });
    expect(second?.created).toBe(true);
    expect(second?.opportunity.id).not.toBe(first?.opportunity.id);
    expect(second?.opportunity.stage).toBe("qualified");

    const { items } = await repo.listOpportunities(soleyId, { buyerCompanyId: company.id });
    expect(items.length).toBe(2); // the won one, plus the new one
  });

  it("fills in the primary contact on first creation and on a later reply if it was missing", async () => {
    const company = await makeCompany("Contact Fill Co");
    const noContact = await createOrAdvanceOpportunityFromReply(repo, soleyId, {
      buyerCompanyId: company.id, primaryContactId: null,
      classification: "positive_interest", messageId: "msg-8a", receivedAt: new Date().toISOString(),
    });
    expect(noContact?.opportunity.primaryContactId).toBeNull();

    // A real contact for this brand, to satisfy setPrimaryContact's own check.
    const src = await repo.insertSource({ provider: "manual", sourceUrl: `https://s.example/${Math.random()}`, title: "t", sourceType: "manual_entry", usageRights: null, jobId: null });
    await repo.upsertBrandCompany({ brandId: soleyId, companyId: company.id, status: "approved", fitScore: null, confidence: null, scoreExplanation: null, flags: [], notes: null });
    const contact = await repo.createContact({
      brandId: soleyId, companyId: company.id, fullName: "Real Contact", role: "Buyer", department: null,
      profileUrl: null, email: "contact@example.com", emailStatus: "found", emailSourceId: null,
      verificationProvider: null, verifiedAt: null, influence: null, confidence: "medium", sourceId: src.id, reviewStatus: "approved",
    });

    const withContact = await createOrAdvanceOpportunityFromReply(repo, soleyId, {
      buyerCompanyId: company.id, primaryContactId: contact.id,
      classification: "meeting_request", messageId: "msg-8b", receivedAt: new Date().toISOString(),
    });
    expect(withContact?.opportunity.primaryContactId).toBe(contact.id);
  });
});
