/**
 * Item #1 (research-tool output -> Campaigns), the "easy half" per the
 * scope decision: the 7 research tools already tag each contact with
 * `discoveredBy` (the provider that found them), but the campaign
 * recipient picker had no way to filter on it - just one flat list.
 *
 * This is a presentational feature (plain array filtering in a client
 * component, no new repo method or DB column), so there's nothing to
 * exercise through a React renderer. What *is* real regression risk is
 * the data contract the UI depends on:
 *  1. listContacts keeps returning discoveredBy per contact (it already
 *     did - this just locks the contract in now that a feature depends
 *     on it).
 *  2. Every contact-discovery provider that can legitimately set
 *     discoveredBy on a Contact (team_page/email_pattern/
 *     google_cse_contact/hunter - see src/server/contacts/router.ts:202)
 *     has a human-readable label in provider_settings, since the filter
 *     dropdown shows that label, not the raw key.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import type { Brand } from "@/server/db/types";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";

let repo: SqliteRepository;
let soley: Brand;

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  const ids = await seedBrands(repo);
  soley = (await repo.getBrand(ids.soleyId))!;

  const company = await repo.insertCompany({
    canonicalName: "source filter test", displayName: "Source Filter Test", normalizedDomain: "sourcefilter.test",
    website: "https://sourcefilter.test", countryCode: "KE", industry: null,
    description: null, buyerType: null, buyingSignal: null,
  });
  await repo.upsertBrandCompany({
    brandId: soley.id, companyId: company.id, status: "new", fitScore: 50, confidence: 50,
    scoreExplanation: null, flags: [], notes: null,
  });
  const src = await repo.insertSource({
    provider: "test", sourceUrl: "https://sourcefilter.test/team", title: "Team",
    sourceType: "contact_discovery", usageRights: null, jobId: null,
  });

  const mk = (fullName: string, discoveredBy: string) => repo.createContact({
    brandId: soley.id, companyId: company.id, fullName, role: null, department: null, profileUrl: null,
    email: `${fullName.toLowerCase().replace(/\s+/g, ".")}@sourcefilter.test`, emailStatus: "found", emailSourceId: src.id,
    verificationProvider: null, verifiedAt: null, influence: null,
    confidence: "medium", sourceId: src.id, reviewStatus: "approved", phone: null, discoveredBy,
  });
  await mk("Team Page Person", "team_page");
  await mk("Pattern Person", "email_pattern");
  await mk("Hunter Person", "hunter");
});

afterAll(() => repo.close());

describe("campaign recipient source filter - data contract (0019+)", () => {
  it("listContacts returns discoveredBy for every approved contact, so the UI can group by it", async () => {
    const { items } = await repo.listContacts(soley.id, { reviewStatus: "approved" });
    expect(items).toHaveLength(3);
    const byName = new Map(items.map((c) => [c.fullName, c.discoveredBy]));
    expect(byName.get("Team Page Person")).toBe("team_page");
    expect(byName.get("Pattern Person")).toBe("email_pattern");
    expect(byName.get("Hunter Person")).toBe("hunter");
  });

  it("filtering the contact list by a discoveredBy value isolates exactly that source's contacts", async () => {
    const { items } = await repo.listContacts(soley.id, { reviewStatus: "approved" });
    const fromTeamPage = items.filter((c) => c.discoveredBy === "team_page");
    expect(fromTeamPage.map((c) => c.fullName)).toEqual(["Team Page Person"]);
  });

  it("every contact-discovery provider that can set discoveredBy has a non-empty human-readable label", async () => {
    const settings = await repo.listProviderSettings();
    const labels = new Map(settings.map((p) => [p.provider, p.label]));
    for (const provider of ["team_page", "email_pattern", "google_cse_contact", "hunter"]) {
      expect(labels.get(provider)).toBeTruthy();
    }
  });
});
