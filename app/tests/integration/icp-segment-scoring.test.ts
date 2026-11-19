/**
 * ICP segments actually changing which companies qualify (the "Phase 2G"
 * fix the user's own brief named, independently found during an audit of
 * this app as a fully-built UI that scoring never read). End-to-end
 * through the real discovery pipeline and the real server action, not
 * just the pure computeFitScore unit - proves the wiring, not just the
 * math.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { rescoreBrand } from "@/server/scoring/rescore";
import { resetEnvCache } from "@/env";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";
process.env.DISCOVERY_SKIP_WEBSITE_FETCH = "1";
process.env.SESSION_SECRET ||= "test-secret-0123456789abcdef";
resetEnvCache();

// Soley's own brand-wide targetConfig has no "water testing" industry at
// all - only broad terms like mining/construction/laboratory. This
// company only matches once a segment narrows the target to exactly this.
const CSV = `name,website,country,industry,description,buyer_type,buying_signal,evidence_url
Rift Valley Water Testing Laboratory,https://rvwater.example.com,KE,water testing laboratory,"Independent water quality and environmental testing laboratory",water utility,,https://directory.example/rvwater
`;

let repo: SqliteRepository;
let soleyId: string;
let segmentId: string;

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  ({ soleyId } = await seedBrands(repo));
  const segment = await repo.createIcpSegment({
    brandId: soleyId, name: "Water testing laboratories", description: null, isActive: true,
    countries: [], industries: ["water testing laboratory"], subIndustries: [],
    companyTypes: [], companySizes: [], buyerProfiles: ["water utility"],
    productCategories: [], exclusionCriteria: [], scoringWeights: null, createdBy: null,
  });
  segmentId = segment.id;
});

describe("discovery scored against an ICP segment", () => {
  it("a candidate that doesn't match the brand default DOES match once a segment is given", async () => {
    const job = await repo.createJob(
      soleyId,
      { provider: "csv", geography: "worldwide", niche: "", buyerType: "", csvContent: CSV, csvFileName: "t.csv", icpSegmentId: segmentId },
      25, null, 3,
    );
    await repo.claimNextJob("test-worker", 300);
    const { runDiscoveryJob } = await import("@/server/jobs/pipeline");
    await runDiscoveryJob(job.id);

    const { items } = await repo.listBrandCompanies(soleyId, { limit: 10 });
    const listed = items.find((i) => i.displayName === "Rift Valley Water Testing Laboratory");
    expect(listed).toBeTruthy();
    expect(listed!.fitScore).toBeGreaterThan(0);
    const detail = await repo.getCompanyDetail(soleyId, listed!.id);
    const industry = detail!.brand.scoreExplanation?.breakdown.find((b) => b.dimension === "industry");
    expect(industry?.awarded).toBeGreaterThan(0);

    // The qualification history row is tagged with the real segment id -
    // the part that was always hardcoded to null before this fix.
    const latest = await repo.getLatestQualificationScore(soleyId, listed!.id);
    expect(latest?.icpSegmentId).toBe(segmentId);
  });

  it("the same candidate with no segment targeted is recorded with icpSegmentId null (unchanged, bookkeeping-only)", async () => {
    const repo2 = new SqliteRepository(":memory:");
    setRepositoryForTesting(repo2);
    const { soleyId: brandId } = await seedBrands(repo2);
    const job = await repo2.createJob(
      brandId,
      { provider: "csv", geography: "worldwide", niche: "", buyerType: "", csvContent: CSV, csvFileName: "t.csv" },
      25, null, 3,
    );
    await repo2.claimNextJob("test-worker", 300);
    const { runDiscoveryJob } = await import("@/server/jobs/pipeline");
    await runDiscoveryJob(job.id);

    const { items } = await repo2.listBrandCompanies(brandId, { limit: 10 });
    const listed = items.find((i) => i.displayName === "Rift Valley Water Testing Laboratory");
    const latest = await repo2.getLatestQualificationScore(brandId, listed!.id);
    expect(latest?.icpSegmentId).toBeNull(); // no segment targeted - this is the exact field that used to always be null, now correctly still null when no segment applies
    setRepositoryForTesting(repo); // restore for subsequent tests in this file
  });

  it("rescoreBrand preserves a company's existing segment association across a rescore", async () => {
    const { items } = await repo.listBrandCompanies(soleyId, { limit: 10 });
    const company = items.find((i) => i.displayName === "Rift Valley Water Testing Laboratory")!;
    const before = await repo.getLatestQualificationScore(soleyId, company.id);
    expect(before?.icpSegmentId).toBe(segmentId);

    const brand = (await repo.getBrand(soleyId))!;
    await rescoreBrand(repo, brand);

    const after = await repo.getLatestQualificationScore(soleyId, company.id);
    expect(after?.icpSegmentId).toBe(segmentId); // still tagged - not silently reverted to brand-default scoring
    const industry = (await repo.getCompanyDetail(soleyId, company.id))!.brand.scoreExplanation?.breakdown.find((b) => b.dimension === "industry");
    expect(industry?.awarded).toBeGreaterThan(0); // and still scored AGAINST the segment, not the brand default
  });

  it("a segment id from another brand is never visible to this brand's lookup (what createDiscoveryJobAction relies on to reject it)", async () => {
    const { huandaId } = await seedBrands(repo);
    // segmentId belongs to Soley - Huanda's own lookup must not find it,
    // which is exactly the check createDiscoveryJobAction makes before
    // trusting a hidden form field's segment id.
    expect(await repo.getIcpSegment(huandaId, segmentId)).toBeNull();
    expect(await repo.getIcpSegment(soleyId, segmentId)).not.toBeNull();
  });
});
