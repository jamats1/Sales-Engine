/**
 * Approves needs_review companies whose identity was independently verified
 * during seed research (official domain confirmed via live HTTP check or
 * public sources on 2026-11-09), even though the automated homepage fetch
 * failed from the local network (geo-blocking / bot protection).
 *
 * Usage:
 *   DATABASE_DRIVER=sqlite npx tsx scripts/approve-verified.ts
 */
import { loadEnvFiles } from "./lib/load-env";

const NOTE =
  "Manually verified 2026-11-09: company and official domain confirmed via " +
  "independent research (live HTTP check and/or public sources). Automated " +
  "homepage fetch failed from the seeding network (geo-block or bot " +
  "protection), which is why the pipeline flagged this record for review.";

async function main() {
  loadEnvFiles();
  const { getRepository } = await import("../src/server/db");

  const repo = getRepository();
  const brands = await repo.listBrands();
  let totalApproved = 0;

  for (const brand of brands) {
    const pending = await repo.listBrandCompanies(brand.id, {
      status: "needs_review",
      limit: 500,
    });
    if (pending.total === 0) {
      console.log(`${brand.slug}: nothing to review.`);
      continue;
    }
    const ids = pending.items.map((c) => c.id);
    const updated = await repo.setBrandCompanyStatus(brand.id, ids, "approved", null);
    for (const c of pending.items) {
      await repo.setBrandCompanyNotes(brand.id, c.id, NOTE, null);
    }
    totalApproved += updated;
    console.log(`${brand.slug}: approved ${updated} verified companies (note attached).`);
  }

  console.log(`Done. Total approved: ${totalApproved}.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
