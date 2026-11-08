/**
 * Integration tests against an in-memory SQLite repository:
 * brand isolation, dedupe/idempotency, job lifecycle, review actions.
 * Website fetches are disabled (DISCOVERY_SKIP_WEBSITE_FETCH=1) to keep
 * tests hermetic — live-fetch evidence is covered by the real import run.
 */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { resetEnvCache } from "@/env";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";
process.env.DISCOVERY_SKIP_WEBSITE_FETCH = "1";
resetEnvCache();

const CSV_A = `name,website,country,industry,description,buyer_type,buying_signal,evidence_url
Nairobi Industrial Supplies,https://nis-kenya.example.com,KE,Industrial equipment,"Distributor of laboratory testing equipment for manufacturers and utilities",technical distributor,"seeking new suppliers",https://directory.example/nis
Cape Mining Services,https://cape-mining.example.com,ZA,Mining services,"Procurement and engineering services for platinum mines",procurement organization,,https://directory.example/cms
Nairobi Industrial Supplies,https://nis-kenya.example.com,KE,Industrial equipment,"DUPLICATE ROW SAME DOMAIN",technical distributor,,https://directory.example/nis
`;

const CSV_B = `name,website,country,industry,description,buyer_type,buying_signal,evidence_url
Nairobi Industrial Supplies,https://nis-kenya.example.com,KE,Industrial equipment,"Same company imported by the other brand",technical distributor,,https://directory.example/nis
Harbor Homeware,https://harbor-home.example.co.uk,GB,Homeware retail,"Retail chain selling storage and kitchen products",retail chain,"private label sourcing",https://directory.example/hh
`;

let repo: SqliteRepository;
let soleyId: string;
let huandaId: string;

async function runCsvJob(brandId: string, csv: string, requested = 25) {
  const job = await repo.createJob(
    brandId,
    { provider: "csv", geography: "worldwide", niche: "", buyerType: "", csvContent: csv, csvFileName: "test.csv" },
    requested,
    null,
    3,
  );
  const claimed = await repo.claimNextJob("test-worker", 300);
  expect(claimed?.id).toBe(job.id);
  const { runDiscoveryJob } = await import("@/server/jobs/pipeline");
  const counts = await runDiscoveryJob(job.id);
  return { job: (await repo.getJob(job.id))!, counts };
}

beforeAll(() => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
});

beforeEach(async () => {
  // Fresh DB per test group is overkill; use a fresh repo instead.
});

describe("seed + job lifecycle", () => {
  it("seeds both brands and runs a CSV job end-to-end", async () => {
    ({ soleyId, huandaId } = await seedBrands(repo));
    expect(soleyId).toBeTruthy();
    expect(huandaId).toBeTruthy();

    const { job, counts } = await runCsvJob(soleyId, CSV_A);
    // 3 rows, one is a same-file duplicate domain → 2 unique identities found.
    expect(job.status).toBe("succeeded");
    expect(counts.accepted).toBe(2);
    expect(counts.duplicate).toBeGreaterThanOrEqual(1);

    const { items, total } = await repo.listBrandCompanies(soleyId, { limit: 50 });
    expect(total).toBe(2);
    const names = items.map((i) => i.displayName).sort();
    expect(names).toEqual(["Cape Mining Services", "Nairobi Industrial Supplies"]);
  });

  it("attaches evidence with source URL and timestamp to every company", async () => {
    const { items } = await repo.listBrandCompanies(soleyId, { limit: 1 });
    const detail = await repo.getCompanyDetail(soleyId, items[0]!.id);
    expect(detail).toBeTruthy();
    expect(detail!.evidence.length).toBeGreaterThan(0);
    const ev = detail!.evidence.find((e) => e.claimType === "discovery_source")!;
    expect(ev.sourceUrl).toBeTruthy();
    expect(new Date(ev.observedAt).getTime()).not.toBeNaN();
    expect(detail!.brand.scoreExplanation?.breakdown).toHaveLength(5);
  });
});

describe("dedupe and idempotency", () => {
  it("re-running the same import creates no new company rows", async () => {
    const before = (await repo.listBrandCompanies(soleyId, { limit: 100 })).total;
    const { counts } = await runCsvJob(soleyId, CSV_A);
    const after = (await repo.listBrandCompanies(soleyId, { limit: 100 })).total;
    expect(after).toBe(before);
    expect(counts.accepted).toBe(0);
    // 2 cross-run duplicates + 1 within-file duplicate row, all caught.
    expect(counts.duplicate).toBe(3);
  });
});

describe("brand isolation", () => {
  it("same company can exist in both brands with separate evaluations", async () => {
    const { counts } = await runCsvJob(huandaId, CSV_B);
    // NIS is known globally; linking to Huanda is a new brand evaluation, not a dup.
    expect(counts.accepted).toBe(2);

    const soleyList = await repo.listBrandCompanies(soleyId, { limit: 100 });
    const huandaList = await repo.listBrandCompanies(huandaId, { limit: 100 });
    const soleyIds = new Set(soleyList.items.map((i) => i.id));
    const huandaIds = new Set(huandaList.items.map((i) => i.id));
    // Harbor Homeware is Huanda-only; Cape Mining is Soley-only.
    const harbor = huandaList.items.find((i) => i.displayName === "Harbor Homeware")!;
    const cape = soleyList.items.find((i) => i.displayName === "Cape Mining Services")!;
    expect(soleyIds.has(harbor.id)).toBe(false);
    expect(huandaIds.has(cape.id)).toBe(false);
    // NIS in both, with independent status.
    const nisSoley = soleyList.items.find((i) => i.displayName === "Nairobi Industrial Supplies")!;
    const nisHuanda = huandaList.items.find((i) => i.displayName === "Nairobi Industrial Supplies")!;
    expect(nisSoley.id).toBe(nisHuanda.id);
    await repo.setBrandCompanyStatus(soleyId, [nisSoley.id], "approved", null);
    const after = await repo.getBrandCompany(huandaId, nisHuanda.id);
    expect(after!.status).not.toBe("approved"); // untouched in the other brand
  });

  it("cross-brand detail access returns null (service-layer isolation)", async () => {
    const huandaList = await repo.listBrandCompanies(huandaId, { limit: 100 });
    const harbor = huandaList.items.find((i) => i.displayName === "Harbor Homeware")!;
    const detail = await repo.getCompanyDetail(soleyId, harbor.id);
    expect(detail).toBeNull();
  });
});

describe("review workflow", () => {
  it("approve/reject updates status and audit log", async () => {
    const { items } = await repo.listBrandCompanies(huandaId, { limit: 10 });
    const target = items.find((i) => i.displayName === "Harbor Homeware")!;
    await repo.setBrandCompanyStatus(huandaId, [target.id], "approved", null);
    const bc = await repo.getBrandCompany(huandaId, target.id);
    expect(bc!.status).toBe("approved");
    const detail = await repo.getCompanyDetail(huandaId, target.id);
    expect(detail!.history.some((h) => h.action === "status:approved")).toBe(true);
  });

  it("flagged rows (unverifiable) land in needs_review", async () => {
    const CSV_FLAGGED = `name,website,country,industry,description
Ghost Company,https://facebook.com/somepage,ZA,,`;
    const { counts } = await runCsvJob(soleyId, CSV_FLAGGED);
    expect(counts.needsReview).toBe(1);
    const { items } = await repo.listBrandCompanies(soleyId, { status: "needs_review", limit: 10 });
    const ghost = items.find((i) => i.displayName === "Ghost Company")!;
    expect(ghost.flags).toContain("generic_platform_url");
  });
});

describe("provider failure handling", () => {
  it("unconfigured search provider fails the job visibly, no crash", async () => {
    delete process.env.GOOGLE_CSE_API_KEY;
    delete process.env.GOOGLE_CSE_CX;
    resetEnvCache();
    const job = await repo.createJob(
      soleyId,
      { provider: "google_cse", geography: "worldwide", niche: "mining", buyerType: "distributor" },
      10,
      null,
      2,
    );
    const claimed = await repo.claimNextJob("test-worker", 300);
    expect(claimed).toBeTruthy();
    const { runDiscoveryJob } = await import("@/server/jobs/pipeline");
    await expect(runDiscoveryJob(job.id)).rejects.toThrow(/GOOGLE_CSE/);
    const { processOneJob } = await import("@/server/jobs/runner");
    // Runner records retry/failure without throwing.
    const id = await processOneJob("test-worker");
    expect(id).toBeNull(); // job was already claimed; nothing else queued
  });
});
