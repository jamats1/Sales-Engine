/**
 * Brand-scoped workspace search for the command palette.
 *
 * Covers company/contact/opportunity/thread lookup across the active brand,
 * ready-to-navigate hrefs, short-query handling, result limits and brand
 * isolation. Runs on in-memory SQLite; no network or provider calls.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import type { Brand } from "@/server/db/types";
import { createManualOpportunity, transitionStage } from "@/server/pipeline/opportunities";
import { searchWorkspace } from "@/server/search";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";

let repo: SqliteRepository;
let soley: Brand;
let huanda: Brand;
let sourceId: string;

interface CompanyFixture {
  id: string;
  name: string;
}

async function addCompany(
  brand: Brand,
  displayName: string,
  extra?: { domain?: string; countryCode?: string; industry?: string },
): Promise<CompanyFixture> {
  const canonicalName = displayName.toLowerCase();
  const normalizedDomain = extra?.domain ?? null;
  const company = await repo.insertCompany({
    canonicalName,
    displayName,
    normalizedDomain,
    website: normalizedDomain ? `https://${normalizedDomain}` : null,
    countryCode: extra?.countryCode ?? "ZA",
    industry: extra?.industry ?? "Industrial equipment",
    description: null,
    buyerType: null,
    buyingSignal: null,
  });
  await repo.upsertBrandCompany({
    brandId: brand.id,
    companyId: company.id,
    status: "approved",
    fitScore: null,
    confidence: null,
    scoreExplanation: null,
    flags: [],
    notes: null,
  });
  return { id: company.id, name: displayName };
}

async function addContact(
  brand: Brand,
  company: CompanyFixture,
  fullName: string,
  email: string,
): Promise<string> {
  const contact = await repo.createContact({
    brandId: brand.id,
    companyId: company.id,
    fullName,
    role: "Buyer",
    department: null,
    profileUrl: null,
    email,
    emailStatus: "found",
    emailSourceId: null,
    verificationProvider: null,
    verifiedAt: null,
    influence: null,
    confidence: null,
    sourceId,
    reviewStatus: "approved",
  });
  return contact.id;
}

async function addThread(
  brand: Brand,
  subject: string,
  contactId: string,
  companyId: string,
): Promise<string> {
  return repo.createThread({
    brandId: brand.id,
    mailboxId: null,
    contactId,
    companyId,
    campaignId: null,
    recipientId: null,
    subject,
    status: "open",
    assignedTo: null,
    starred: false,
    needsAttention: false,
    isRead: false,
    lastMessageAt: new Date().toISOString(),
  });
}

let acme: CompanyFixture;
let beta: CompanyFixture;
let huandaOnly: CompanyFixture;
let acmeContactId: string;
let acmeOpportunityId: string;
let acmeThreadId: string;

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  const { soleyId, huandaId } = await seedBrands(repo);
  soley = (await repo.getBrand(soleyId))!;
  huanda = (await repo.getBrand(huandaId))!;
  sourceId = (await repo.insertSource({
    provider: "manual",
    sourceUrl: "https://example.test/search-fixture",
    title: "Search fixture",
    sourceType: "manual",
    usageRights: null,
    jobId: null,
  })).id;

  acme = await addCompany(soley, "Acme Pumps", {
    domain: "acmepumps.co.za", countryCode: "ZA", industry: "Pumps and valves",
  });
  beta = await addCompany(soley, "Beta Valves", {
    domain: "betavalves.co.za", countryCode: "KE", industry: "Industrial valves",
  });
  huandaOnly = await addCompany(huanda, "Huanda Unique Trading", {
    domain: "huanda-unique.example", countryCode: "CN", industry: "Home goods",
  });

  acmeContactId = await addContact(soley, acme, "Jane Doe", "jane@acmepumps.co.za");
  await addContact(soley, beta, "Bob Smith", "bob@betavalves.co.za");
  await addContact(huanda, huandaOnly, "Zola Huanda", "zola@huanda-unique.example");

  const acmeOpportunity = await createManualOpportunity(repo, soley, {
    buyerCompanyId: acme.id,
    nextAction: "Follow up on the RFQ for borehole pumps",
  });
  acmeOpportunityId = acmeOpportunity.id;
  await transitionStage(repo, soley.id, acmeOpportunity.id, "rfq_received", null);
  await createManualOpportunity(repo, soley, {
    buyerCompanyId: beta.id,
    nextAction: "Send updated catalogue",
  });
  await createManualOpportunity(repo, huanda, {
    buyerCompanyId: huandaOnly.id,
    nextAction: "Huanda unique follow-up",
  });

  acmeThreadId = await addThread(soley, "Borehole pump RFQ for Acme", acmeContactId, acme.id);
  await addThread(soley, "Catalogue request", (await repo.listContacts(soley.id, { limit: 1000 })).items
    .find((c) => c.email === "bob@betavalves.co.za")!.id, beta.id);
  const huandaContact = (await repo.listContacts(huanda.id, { limit: 1000 })).items
    .find((c) => c.email === "zola@huanda-unique.example")!;
  await addThread(huanda, "Huanda unique enquiry", huandaContact.id, huandaOnly.id);
});

afterAll(() => repo.close());

describe("workspace search", () => {
  it("finds companies by name and domain with company links and metadata", async () => {
    const byName = await searchWorkspace(repo, soley.id, "acme");
    expect(byName.companies).toHaveLength(1);
    expect(byName.companies[0]).toMatchObject({
      id: acme.id,
      title: "Acme Pumps",
      href: `/companies/${acme.id}`,
    });
    expect(byName.companies[0]!.subtitle).toContain("ZA");

    const byDomain = await searchWorkspace(repo, soley.id, "acmepumps.co.za");
    expect(byDomain.companies.map((c) => c.id)).toContain(acme.id);
  });

  it("finds contacts by name, email and company name", async () => {
    const byName = await searchWorkspace(repo, soley.id, "jane");
    expect(byName.contacts).toHaveLength(1);
    expect(byName.contacts[0]).toMatchObject({
      title: "Jane Doe",
      href: `/companies/${acme.id}`,
    });
    expect(byName.contacts[0]!.subtitle).toContain("jane@acmepumps.co.za");

    expect((await searchWorkspace(repo, soley.id, "bob@betavalves")).contacts.map((c) => c.title))
      .toEqual(["Bob Smith"]);
    expect((await searchWorkspace(repo, soley.id, "Beta Valves")).contacts.map((c) => c.title))
      .toEqual(["Bob Smith"]);
  });

  it("finds opportunities by buyer, stage label and next action", async () => {
    const byBuyer = await searchWorkspace(repo, soley.id, "acme");
    expect(byBuyer.opportunities).toHaveLength(1);
    expect(byBuyer.opportunities[0]).toMatchObject({
      id: acmeOpportunityId,
      title: "Acme Pumps",
      href: `/pipeline/${acmeOpportunityId}`,
    });
    expect(byBuyer.opportunities[0]!.subtitle).toContain("RFQ received");

    const byStage = await searchWorkspace(repo, soley.id, "rfq");
    expect(byStage.opportunities.some((o) => o.id === acmeOpportunityId)).toBe(true);

    const byNextAction = await searchWorkspace(repo, soley.id, "catalogue");
    expect(byNextAction.opportunities.map((o) => o.title)).toEqual(["Beta Valves"]);
  });

  it("finds inbox threads by subject, contact name and company", async () => {
    const bySubject = await searchWorkspace(repo, soley.id, "borehole");
    expect(bySubject.threads).toHaveLength(1);
    expect(bySubject.threads[0]).toMatchObject({
      id: acmeThreadId,
      title: "Borehole pump RFQ for Acme",
      href: `/inbox/${acmeThreadId}`,
    });
    expect(bySubject.threads[0]!.subtitle).toContain("Jane Doe");

    expect((await searchWorkspace(repo, soley.id, "jane")).threads.map((t) => t.id))
      .toContain(acmeThreadId);
    expect((await searchWorkspace(repo, soley.id, "acme")).threads.map((t) => t.id))
      .toContain(acmeThreadId);
  });

  it("returns all groups empty for short, blank and unmatched queries", async () => {
    for (const query of ["", "   ", "a", "zzzz-no-match"]) {
      const result = await searchWorkspace(repo, soley.id, query);
      expect(result).toEqual({ companies: [], contacts: [], opportunities: [], threads: [] });
    }
  });

  it("never leaks another brand's companies, contacts, opportunities or threads", async () => {
    const soleySearch = await searchWorkspace(repo, soley.id, "huanda");
    expect(soleySearch).toEqual({ companies: [], contacts: [], opportunities: [], threads: [] });

    const huandaSearch = await searchWorkspace(repo, huanda.id, "huanda");
    expect(huandaSearch.companies.map((c) => c.title)).toContain("Huanda Unique Trading");
    expect(huandaSearch.contacts.map((c) => c.title)).toContain("Zola Huanda");
    expect(huandaSearch.opportunities.map((o) => o.title)).toContain("Huanda Unique Trading");
    expect(huandaSearch.threads.map((t) => t.title)).toContain("Huanda unique enquiry");
  });

  it("caps each result group to a compact palette-sized set", async () => {
    for (let i = 1; i <= 8; i += 1) {
      const company = await addCompany(soley, `Zulu Search Company ${i}`);
      const contact = await addContact(soley, company, `Zulu Contact ${i}`, `zulu${i}@example.test`);
      await addThread(soley, `Zulu Thread ${i}`, contact, company.id);
    }
    const result = await searchWorkspace(repo, soley.id, "zulu");
    expect(result.companies.length).toBeLessThanOrEqual(6);
    expect(result.companies).toHaveLength(6);
    expect(result.contacts).toHaveLength(5);
    expect(result.threads).toHaveLength(5);
  });
});
