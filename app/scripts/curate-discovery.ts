/**
 * Curate discovered companies: reject off-target finds with an audit note.
 * Usage: npx tsx scripts/curate-discovery.ts <brand-slug> <"Name 1|Name 2"> <reason>
 */
import { loadEnvFiles } from "./lib/load-env";

async function main() {
  loadEnvFiles();
  const [brandSlug, namesArg, reason] = process.argv.slice(2);
  if (!brandSlug || !namesArg || !reason) {
    console.error('Usage: npx tsx scripts/curate-discovery.ts <brand-slug> "Name 1|Name 2" <reason>');
    process.exit(1);
  }
  const names = namesArg.split("|").map((n) => n.trim()).filter(Boolean);
  const { getRepository } = await import("../src/server/db");
  const repo = getRepository();
  const brand = await repo.getBrand(brandSlug);
  if (!brand) {
    console.error(`Unknown brand "${brandSlug}"`);
    process.exit(1);
  }
  const { items } = await repo.listBrandCompanies(brand.id, { limit: 10000 });
  for (const name of names) {
    const hit = items.find((i) => i.displayName.toLowerCase() === name.toLowerCase());
    if (!hit) {
      console.log(`  SKIP ${name} — not found in ${brand.slug}`);
      continue;
    }
    await repo.setBrandCompanyNotes(brand.id, hit.id, `Rejected in validation curation: ${reason}`, null);
    await repo.setBrandCompanyStatus(brand.id, [hit.id], "rejected", null);
    console.log(`  REJECTED ${name}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
