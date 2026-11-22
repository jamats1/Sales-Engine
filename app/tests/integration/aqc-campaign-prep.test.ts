/**
 * Phase 8.2 regression test: campaign preparation for a newly-qualified
 * company must add exactly one recipient and create exactly one draft, even
 * if run twice — the brief's own requirement to "prevent duplicate
 * recipients and duplicate messages".
 */
import { beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { prepareCampaignForCompany } from "@/server/aqc/campaign-integration";
import type { AiProvider } from "@/server/ai/types";
import { resetEnvCache } from "@/env";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";
resetEnvCache();

const fakeAi: AiProvider = {
  name: "fake",
  isConfigured: () => true,
  setupHint: () => null,
  extractClaims: async () => [],
  complete: async () => JSON.stringify({ subject: "A quick question about your lab", body: "Hello — reaching out about our measurement instruments. Would you be open to a short call?" }),
};

let repo: SqliteRepository;
let soleyId: string;
let companyId: string;
let campaignId: string;
const campaignIdByName = new Map<string, string>();

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  ({ soleyId } = await seedBrands(repo));

  const company = await repo.insertCompany({
    canonicalName: "testcorp", displayName: "TestCorp Laboratories", normalizedDomain: "testcorp.example",
    website: "https://testcorp.example", countryCode: "ZA", industry: "Industrial testing",
    description: "Runs a quality control laboratory", buyerType: "manufacturer", buyingSignal: null,
  });
  companyId = company.id;
  await repo.upsertBrandCompany({
    brandId: soleyId, companyId, status: "approved", fitScore: 80, confidence: 80,
    scoreExplanation: null, flags: ["aqc_qualified_end_user_prospect"], notes: null,
  });

  const productId = await repo.createProduct({
    brandId: soleyId, catalogName: "Htlab", category: "Hydrothermal Synthesis Reactors",
    description: "test", industries: [], sourceUrl: "https://soley-b2b.com/downloads/Htlab.pdf",
  });
  await repo.replaceCompanyProductMatches(soleyId, companyId, [{
    brandId: soleyId, companyId, productId, classification: "strong_fit",
    matchScore: 80, reasoning: "matched on assay lab, quality control laboratory", recommendedApproach: null,
  }]);

  const source = await repo.insertSource({ provider: "website_fetch", sourceUrl: "https://testcorp.example", title: null, sourceType: "company_website", usageRights: null, jobId: null });
  await repo.createContact({
    brandId: soleyId, companyId, fullName: "Jane Doe", role: "Procurement Manager", department: null,
    profileUrl: null, email: "jane@testcorp.example", emailStatus: "found", emailSourceId: null,
    verificationProvider: null, verifiedAt: null, influence: null, confidence: null, sourceId: source.id,
    reviewStatus: "approved", phone: null, discoveredBy: "team_page", flags: ["aqc_confirmed_decision_maker"],
    publishedTitle: "Procurement Manager", authoritySourceId: source.id, authorityClassifiedAt: new Date().toISOString(),
  } as never);

  campaignId = await repo.createCampaign({
    brandId: soleyId, name: "Campaign — Industrial testing laboratories", description: null,
    targetMarket: null, country: null, industry: null, offering: "Soley lab equipment", status: "draft",
    tone: "professional", aiEnabled: true, mailboxIds: [], dailyLimit: 50, timezone: "UTC",
    permittedDays: [1, 2, 3, 4, 5], windowStartHour: 8, windowEndHour: 17, scheduleAt: null, createdBy: null,
  });
  campaignIdByName.set("Campaign — Industrial testing laboratories", campaignId);
});

describe("prepareCampaignForCompany", () => {
  it("adds the recipient and creates one draft on the first run", async () => {
    const detail = (await repo.getCompanyDetail(soleyId, companyId))!;
    const matches = await repo.listCompanyProductMatches(soleyId, companyId);
    const contacts = (await repo.listContacts(soleyId, { companyId, limit: 10 })).items;
    const result = await prepareCampaignForCompany(repo, fakeAi, soleyId, detail, "qualified_end_user_prospect", matches, contacts, campaignIdByName);

    expect(result.campaignName).toBe("Campaign — Industrial testing laboratories");
    expect(result.recipientAdded).toBe(true);
    expect(result.draftCreated).toBe(true);

    const recipients = await repo.listCampaignRecipients(campaignId);
    expect(recipients.total).toBe(1);
    const drafts = await repo.listPersonalizedEmailDrafts(soleyId, { companyId });
    expect(drafts.length).toBe(1);
  });

  it("is idempotent — running again adds no duplicate recipient or draft", async () => {
    const detail = (await repo.getCompanyDetail(soleyId, companyId))!;
    const matches = await repo.listCompanyProductMatches(soleyId, companyId);
    const contacts = (await repo.listContacts(soleyId, { companyId, limit: 10 })).items;
    const result = await prepareCampaignForCompany(repo, fakeAi, soleyId, detail, "qualified_end_user_prospect", matches, contacts, campaignIdByName);

    expect(result.recipientAdded).toBe(false);
    expect(result.recipientDuplicate).toBe(true);
    expect(result.draftCreated).toBe(false);
    expect(result.skippedReason).toMatch(/already exists/);

    const recipients = await repo.listCampaignRecipients(campaignId);
    expect(recipients.total).toBe(1);
    const drafts = await repo.listPersonalizedEmailDrafts(soleyId, { companyId });
    expect(drafts.length).toBe(1);
  });
});
