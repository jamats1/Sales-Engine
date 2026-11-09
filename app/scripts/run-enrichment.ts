/**
 * One-off REAL free-mode enrichment batch against the live Supabase project
 * (Phase D validation). Team-page provider only; $0 budget; no email sending.
 * Does NOT change the app's DATABASE_DRIVER — constructs the Supabase
 * repository explicitly for this run.
 *
 * Usage:
 *   NODE_USE_ENV_PROXY=1 HTTPS_PROXY=... npx tsx scripts/run-enrichment.ts --brand=soley-b2b --limit=5
 */
import { loadEnvFiles } from "./lib/load-env";

async function main() {
  loadEnvFiles();
  const args = new Map(process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)=(.*)$/);
    return m ? [m[1]!, m[2]!] : [a.replace(/^--/, ""), "true"];
  }));
  const brandSlug = args.get("brand") ?? "soley-b2b";
  const limit = Math.min(Number(args.get("limit") ?? 5), 20);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new Error("Supabase env vars missing");

  const { SupabaseRepository } = await import("../src/server/db/supabase");
  const { runContactEnrichment } = await import("../src/server/contacts/router");
  const { TeamPageProvider } = await import("../src/server/contacts/providers/team-page");

  const repo = new SupabaseRepository(url, serviceKey);
  const brand = (await repo.listBrands()).find((b) => b.slug === brandSlug);
  if (!brand) throw new Error(`brand ${brandSlug} not found`);

  const before = await repo.listProviderAttempts(brand.id, { limit: 1 });
  const startedAt = new Date().toISOString();
  console.log(`[run] brand=${brand.name} limit=${limit} (free mode, team_page only)`);

  const summary = await runContactEnrichment(repo, brand, {
    companyLimit: limit,
    perCompanyLimit: 6,
    cooldownDays: 7,
    providers: [new TeamPageProvider()], // team-page only, per authorization
  });
  console.log("[summary]", JSON.stringify(summary, null, 1));

  // Per-company detail for the validation report.
  const attempts = await repo.listProviderAttempts(brand.id, { limit: 100 });
  const fresh = attempts.items.filter((a) => a.createdAt >= startedAt);
  console.log(`[attempts this run] ${fresh.length}`);
  for (const a of fresh) {
    console.log(`  ${a.provider} ${a.status} results=${a.results} cost=$${(a.costCents / 100).toFixed(2)} company=${a.companyId ?? "—"} ${a.error ?? ""}`);
  }
  void before;
}

main().catch((e) => { console.error(e); process.exit(1); });
