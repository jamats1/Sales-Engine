/**
 * Phase 8.1 regression test for a real bug found and fixed in this same
 * session: the autopilot's first implementation reprocessed EVERY company
 * regardless of status, silently overriding 19 companies a human had
 * already approved. The fix scopes the autopilot to the genuine backlog
 * ("new" / "needs_review") only — an already-approved or already-rejected
 * company is a final decision the autopilot must never touch again.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { runAutonomousQualityControl } from "@/server/aqc/autopilot";
import { resetEnvCache } from "@/env";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";
process.env.DISCOVERY_SKIP_WEBSITE_FETCH = "1";
resetEnvCache();

const CSV = `name,website,country,industry,description,buyer_type,buying_signal,evidence_url
Already Approved Co,https://already-approved.example.com,ZA,Mining,"A real mining company a human already approved",mine,,https://directory.example/a
Fresh Backlog Co,https://fresh-backlog.example.com,ZA,Laboratory equipment,"Distributor of laboratory instruments across Africa",technical distributor,,https://directory.example/b
`;

let repo: SqliteRepository;
let soleyId: string;
let approvedCompanyId: string;
let backlogCompanyId: string;

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  ({ soleyId } = await seedBrands(repo));
  const job = await repo.createJob(
    soleyId,
    { provider: "csv", geography: "worldwide", niche: "", buyerType: "", csvContent: CSV, csvFileName: "t.csv" },
    25, null, 3,
  );
  await repo.claimNextJob("test-worker", 300);
  const { runDiscoveryJob } = await import("@/server/jobs/pipeline");
  await runDiscoveryJob(job.id);

  const { items } = await repo.listBrandCompanies(soleyId, { limit: 10 });
  approvedCompanyId = items.find((i) => i.displayName === "Already Approved Co")!.id;
  backlogCompanyId = items.find((i) => i.displayName === "Fresh Backlog Co")!.id;

  // Simulate a prior human decision — exactly what the real production bug overrode.
  await repo.setBrandCompanyStatus(soleyId, [approvedCompanyId], "approved", null);
  await repo.setBrandCompanyNotes(soleyId, approvedCompanyId, "Approved by a human reviewer.", null);
});

describe("runAutonomousQualityControl — scope boundary", () => {
  it("never touches a company a human already approved", async () => {
    const before = await repo.getCompanyDetail(soleyId, approvedCompanyId);
    const brand = (await repo.getBrand(soleyId))!;
    await runAutonomousQualityControl(repo, brand);
    const after = await repo.getCompanyDetail(soleyId, approvedCompanyId);

    expect(after!.brand.status).toBe("approved");
    expect(after!.brand.notes).toBe(before!.brand.notes);
    expect(after!.brand.flags.some((f) => f.startsWith("aqc_"))).toBe(false);
  });

  it("still processes a genuine backlog company (new/needs_review)", async () => {
    const brand = (await repo.getBrand(soleyId))!;
    await runAutonomousQualityControl(repo, brand);
    const after = await repo.getCompanyDetail(soleyId, backlogCompanyId);
    expect(after!.brand.flags.some((f) => f.startsWith("aqc_"))).toBe(true);
  });

  it("is idempotent — re-running creates no duplicate validation rows for an already-resolved backlog company", async () => {
    const brand = (await repo.getBrand(soleyId))!;
    const before = await repo.listQualityValidations(soleyId, { entityId: backlogCompanyId });
    await runAutonomousQualityControl(repo, brand);
    const after = await repo.listQualityValidations(soleyId, { entityId: backlogCompanyId });
    expect(after.length).toBe(before.length);
  });
});

/**
 * Phase 8.2 regression test for a second real bug found and fixed in this
 * same session: product matches were only ever computed once ("if
 * matches.length === 0"), so a company reprocessed after NEW research
 * evidence was added kept its stale, pre-evidence match classification
 * forever. The fix recomputes matches from current evidence on every run.
 */
describe("runAutonomousQualityControl — product matches reflect current evidence", () => {
  it("recomputes a company's product match instead of trusting a stale stored one", async () => {
    const repo2 = new SqliteRepository(":memory:");
    setRepositoryForTesting(repo2);
    const { soleyId: brandId } = await seedBrands(repo2);

    const productId = await repo2.createProduct({
      brandId, catalogName: "Htlab", category: "Hydrothermal Synthesis Reactors",
      description: "test", industries: [], sourceUrl: null,
    });

    const company = await repo2.insertCompany({
      canonicalName: "stalematchco", displayName: "Stale Match Co", normalizedDomain: "stalematch.example",
      website: "https://stalematch.example", countryCode: "ZA", industry: "Mining",
      description: "A real mining company.", buyerType: "manufacturer", buyingSignal: null,
    });
    await repo2.upsertBrandCompany({
      brandId, companyId: company.id, status: "needs_review", fitScore: 50, confidence: 50,
      scoreExplanation: null, flags: [], notes: null,
    });

    // A stale "no_fit" row, as if computed before the real evidence below existed.
    await repo2.replaceCompanyProductMatches(brandId, company.id, [{
      brandId, companyId: company.id, productId, classification: "no_fit",
      matchScore: 0, reasoning: "stale, pre-evidence", recommendedApproach: null,
    }]);

    // Real evidence added AFTER that stale match was computed — two
    // independent keyword hits ("assay lab", "mining") for this category.
    const source = await repo2.insertSource({ provider: "website_fetch", sourceUrl: "https://stalematch.example", title: null, sourceType: "company_website", usageRights: null, jobId: null });
    await repo2.insertEvidence({
      companyId: company.id, sourceId: source.id, claimType: "ai:description",
      claimText: "Operates its own assay laboratory for ore analysis, serving its mining operations.",
      excerpt: "assay laboratory for ore analysis", observedAt: source.accessedAt, confidence: 90,
    });

    const brand = (await repo2.getBrand(brandId))!;
    await runAutonomousQualityControl(repo2, brand);

    const matches = await repo2.listCompanyProductMatches(brandId, company.id);
    expect(matches.find((m) => m.productId === productId)?.classification).toBe("strong_fit");
    const after = await repo2.getCompanyDetail(brandId, company.id);
    expect(after!.brand.status).toBe("approved");
    expect(after!.brand.flags).toContain("aqc_qualified_end_user_prospect");
  });
});
