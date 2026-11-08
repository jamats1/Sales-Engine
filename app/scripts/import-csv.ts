/**
 * CLI CSV import: queues + runs a discovery job from a CSV file.
 * Usage:
 *   npx tsx scripts/import-csv.ts <brand-slug> <path-to.csv> [targetCount]
 * Example:
 *   npx tsx scripts/import-csv.ts soley-b2b ../seeds/soley_companies.csv 50
 */
import { loadEnvFiles } from "./lib/load-env";
import { readFileSync } from "node:fs";
import path from "node:path";

async function main() {
  loadEnvFiles();
  const { getRepository } = await import("../src/server/db");
  const { seedBrands } = await import("../src/server/seed/brands");
  const { runDiscoveryJob } = await import("../src/server/jobs/pipeline");

  const [brandSlug, csvPath, countArg] = process.argv.slice(2);
  if (!brandSlug || !csvPath) {
    console.error("Usage: npx tsx scripts/import-csv.ts <brand-slug> <path-to.csv> [targetCount]");
    process.exit(1);
  }
  const target = Math.max(1, parseInt(countArg ?? "50", 10) || 50);
  const repo = getRepository();
  await seedBrands(repo);
  const brand = await repo.getBrand(brandSlug);
  if (!brand) {
    console.error(`Unknown brand slug "${brandSlug}". Expected soley-b2b or huanda-shop.`);
    process.exit(1);
  }
  const abs = path.resolve(csvPath);
  const content = readFileSync(abs, "utf8");
  const job = await repo.createJob(
    brand.id,
    {
      provider: "csv",
      geography: "worldwide",
      niche: "",
      buyerType: "",
      csvContent: content,
      csvFileName: path.basename(abs),
    },
    target,
    null,
    3,
  );
  const claimed = await repo.claimNextJob(`cli-${process.pid}`, 300);
  if (!claimed || claimed.id !== job.id) {
    console.error("Could not claim the queued job (another worker running?).");
    process.exit(1);
  }
  const counts = await runDiscoveryJob(claimed.id);
  console.log(
    `Import complete → found=${counts.found} accepted(new)=${counts.accepted} duplicates=${counts.duplicate} needsReview=${counts.needsReview} rejected=${counts.rejected}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
