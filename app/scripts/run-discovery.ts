/**
 * Queue + run one live discovery job and print per-candidate outcomes.
 * Usage:
 *   npx tsx scripts/run-discovery.ts <brand-slug> <provider> <geography> <niche> <buyerType> <count> [segmentNameSubstring]
 * Example:
 *   npx tsx scripts/run-discovery.ts soley-b2b wikidata ZA,NG,KE "industrial equipment" distributor 12
 *   npx tsx scripts/run-discovery.ts soley-b2b google_cse ZW,BW,ZA,KE,RW,TZ "" "" 10 "Laboratory equipment distributors"
 */
import { loadEnvFiles } from "./lib/load-env";

async function main() {
  loadEnvFiles();
  const [brandSlug, provider, geography, niche, buyerType, countArg, segmentArg] = process.argv.slice(2);
  if (!brandSlug || !provider || !geography) {
    console.error("Usage: npx tsx scripts/run-discovery.ts <brand-slug> <provider> <geography> <niche> <buyerType> <count> [segmentNameSubstring]");
    process.exit(1);
  }
  const target = Math.max(1, parseInt(countArg ?? "10", 10) || 10);

  const { getRepository } = await import("../src/server/db");
  const repo = getRepository();
  const brand = await repo.getBrand(brandSlug);
  if (!brand) {
    console.error(`Unknown brand slug "${brandSlug}".`);
    process.exit(1);
  }

  let icpSegmentId: string | null = null;
  if (segmentArg) {
    const segments = await repo.listIcpSegments(brand.id, { includeInactive: false });
    const match = segments.find((s) => s.name.toLowerCase().includes(segmentArg.toLowerCase()));
    if (!match) {
      console.error(`No active segment matching "${segmentArg}". Available: ${segments.map((s) => s.name).join(", ")}`);
      process.exit(1);
    }
    icpSegmentId = match.id;
    console.log(`Targeting segment: ${match.name} (${match.id})`);
  }

  const job = await repo.createJob(
    brand.id,
    {
      provider: provider as "csv" | "google_cse" | "wikidata",
      geography,
      niche: niche ?? "",
      buyerType: buyerType ?? "",
      icpSegmentId,
    },
    target,
    null,
    3,
  );
  console.log(`Job ${job.id} queued for ${brand.slug} via ${provider} (target ${target})`);

  // processOneJob claims, runs, and records retry/failure correctly.
  const { processOneJob } = await import("../src/server/jobs/runner");
  const processedId = await processOneJob(`cli-${process.pid}`);
  if (processedId !== job.id) {
    console.error("The queued job was not picked up (another worker running?).");
    process.exit(1);
  }

  const final = await repo.getJob(job.id);
  console.log(`Job status: ${final?.status}${final?.error ? ` — error: ${final.error}` : ""}`);

  const results = await repo.listJobResults(job.id, 200);
  console.log(`\nPer-candidate results (${results.length}):`);
  for (const r of results) {
    let extra = "";
    if (r.companyId) {
      const detail = await repo.getCompanyDetail(brand.id, r.companyId);
      if (detail) {
        const src = detail.evidence.find((e) => e.claimType === "discovery_source");
        extra = ` | fit=${detail.brand.fitScore} conf=${detail.brand.confidence} | ${detail.website ?? "no-site"} | src=${src?.sourceUrl ?? "?"}`;
      }
    }
    console.log(`  [${r.outcome}] ${r.companyName ?? r.identityKey}${r.reason ? ` — ${r.reason}` : ""}${extra}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
