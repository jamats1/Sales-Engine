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
