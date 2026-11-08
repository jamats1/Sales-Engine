/**
 * PRD §7.2 validation: scoring weights must be configurable per brand,
 * persisted, and re-applied reproducibly — without clobbering human
 * review decisions (status) or notes.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands, SOLEY_TARGET } from "@/server/seed/brands";
import { computeFitScore } from "@/server/scoring/fitScore";
import { rescoreBrand } from "@/server/scoring/rescore";
import { resetEnvCache } from "@/env";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";
process.env.DISCOVERY_SKIP_WEBSITE_FETCH = "1";
resetEnvCache();

const CSV = `name,website,country,industry,description,buyer_type,buying_signal,evidence_url
Nairobi Industrial Supplies,https://nis-kenya.example.com,KE,Industrial equipment,"Distributor of laboratory testing equipment for manufacturers and utilities",technical distributor,"seeking new suppliers",https://directory.example/nis
Cape Mining Services,https://cape-mining.example.com,ZA,Mining services,"Procurement and engineering services for platinum mines",procurement organization,,https://directory.example/cms
`;

let repo: SqliteRepository;
let soleyId: string;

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
});

describe("configurable scoring weights (PRD §7.2)", () => {
  it("custom weights change the computed total for the same company", () => {
    // Same target config, different weights: an industry match in an
    // off-geography country (FR is not in Soley's default countries).
    const company = {
      displayName: "Geo Test", countryCode: "FR", industry: "industrial equipment",
      description: null, buyerType: null, buyingSignal: null,
    };
    const mk = (weights: never) => ({ targetConfig: SOLEY_TARGET, scoringConfig: { weights } }) as never;
    const a = computeFitScore({
      company, evidenceCount: 1,
      brand: mk({ industry: 30, buyerRole: 25, sourcing: 20, signal: 15, geography: 10 } as never),
    });
    const b = computeFitScore({
      company, evidenceCount: 1,
      brand: mk({ industry: 10, buyerRole: 10, sourcing: 10, signal: 10, geography: 60 } as never),
    });
    expect(a.total).toBeGreaterThan(0);
    expect(a.total).not.toBe(b.total); // industry weight 30→10 shrinks the industry award
    expect(a.weights.industry).toBe(30);
    expect(b.weights.geography).toBe(60);
    expect(b.breakdown.find((x) => x.dimension === "geography")!.awarded).toBe(0);
  });

  it("updateBrandConfigs persists and drives rescoreBrand; status and notes survive", async () => {
    const { items } = await repo.listBrandCompanies(soleyId, { limit: 10 });
    expect(items.length).toBe(2);
    const target = items.find((i) => i.displayName === "Cape Mining Services")!;
    const before = await repo.getCompanyDetail(soleyId, target.id);
    expect(before).toBeTruthy();

    // Human decisions that must survive a re-score.
    await repo.setBrandCompanyStatus(soleyId, [target.id], "approved", null);
    await repo.setBrandCompanyNotes(soleyId, target.id, "Verified by audit.", null);

    // Switch to geography-heavy weights (ZA is in Soley's default countries).
    const brand = (await repo.getBrand(soleyId))!;
    const newWeights = { industry: 10, buyerRole: 10, sourcing: 10, signal: 10, geography: 60 };
    await repo.updateBrandConfigs(soleyId, brand.targetConfig, { weights: newWeights });

    const reloaded = (await repo.getBrand(soleyId))!;
    expect(reloaded.scoringConfig.weights).toEqual(newWeights);

    const { rescored } = await rescoreBrand(repo, reloaded);
    expect(rescored).toBe(2);

    const after = await repo.getCompanyDetail(soleyId, target.id);
    expect(after!.brand.status).toBe("approved"); // human decision preserved
    expect(after!.brand.notes).toBe("Verified by audit."); // notes preserved
    expect(after!.brand.fitScore).not.toBe(before!.brand.fitScore); // weights actually applied
    const geo = after!.brand.scoreExplanation?.breakdown.find((b) => b.dimension === "geography");
    expect(geo?.weight).toBe(60);
    expect(geo?.awarded).toBe(60); // ZA in target geography → full geography points
  });
});
