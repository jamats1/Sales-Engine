/**
 * Test-only CLI: inserts N "sent" email_events for a brand, so e2e tests can
 * assert on a real, nonzero *tracked* metric without needing a live SMTP
 * send. Mirrors scripts/import-csv.ts's argument convention.
 *
 * Usage: npx tsx tests/e2e/seed-email-events.ts <brand-slug> <count>
 */
import { loadEnvFiles } from "../../scripts/lib/load-env";

async function main() {
  loadEnvFiles();
  const { getRepository } = await import("../../src/server/db");

  const [brandSlug, countArg] = process.argv.slice(2);
  if (!brandSlug) {
    console.error("Usage: npx tsx tests/e2e/seed-email-events.ts <brand-slug> <count>");
    process.exit(1);
  }
  const count = Math.max(1, parseInt(countArg ?? "1", 10) || 1);
  const repo = getRepository();
  const brand = await repo.getBrand(brandSlug);
  if (!brand) {
    console.error(`Unknown brand slug "${brandSlug}".`);
    process.exit(1);
  }
  for (let i = 0; i < count; i++) {
    await repo.addEvent({ brandId: brand.id, messageId: null, type: "sent", provider: "smtp", payload: {} });
  }
  console.log(`Seeded ${count} "sent" event(s) for ${brandSlug}.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
