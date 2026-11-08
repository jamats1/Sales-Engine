/**
 * Recompute fit scores for ALL brands with the current scorer (fit-1.1.0)
 * and print the before/after delta per brand. Statuses and notes are
 * preserved by rescoreBrand — only scores/explanations change.
 */
import { loadEnvFiles } from "./lib/load-env";

async function main() {
  loadEnvFiles();
  const { getRepository } = await import("../src/server/db");
  const { rescoreBrand } = await import("../src/server/scoring/rescore");
  const repo = getRepository();

  for (const brand of await repo.listBrands()) {
    const before = await repo.listBrandCompanies(brand.id, { limit: 10000 });
    const beforeMap = new Map(before.items.map((i) => [i.id, i.fitScore ?? 0]));
    const { rescored } = await rescoreBrand(repo, brand);
    const after = await repo.listBrandCompanies(brand.id, { limit: 10000 });

    let raised = 0;
    let lowered = 0;
    let gated = 0;
    const bigDrops: string[] = [];
    for (const item of after.items) {
      const b = beforeMap.get(item.id) ?? 0;
      const a = item.fitScore ?? 0;
      if (a > b) raised++;
      if (a < b) lowered++;
      const detail = await repo.getCompanyDetail(brand.id, item.id);
      if (detail?.brand.scoreExplanation?.gate?.applied) {
        gated++;
        if (b - a >= 20) bigDrops.push(`${item.displayName}: ${b} → ${a}`);
      }
    }
    console.log(`\n${brand.slug}: ${rescored} rescored | raised=${raised} lowered=${lowered} gated=${gated}`);
    if (bigDrops.length) {
      console.log("  Notable drops (gate applied, Δ≥20):");
      for (const d of bigDrops.slice(0, 15)) console.log(`   - ${d}`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
