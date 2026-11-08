/** Prints company counts per brand and status. */
import { loadEnvFiles } from "./lib/load-env";

async function main() {
  loadEnvFiles();
  const { getRepository } = await import("../src/server/db");
  const repo = getRepository();
  for (const b of await repo.listBrands()) {
    const stats = await repo.getDashboardStats(b.id);
    console.log(b.slug, JSON.stringify({ total: stats.totalCompanies, ...stats.byStatus }));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
