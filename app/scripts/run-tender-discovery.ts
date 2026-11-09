/**
 * One-off REAL free-mode procurement-intelligence validation run against the
 * live Supabase project (Phase E). Public tender portals + GDELT only;
 * $0 budget; no email sending. Does NOT change the app's DATABASE_DRIVER —
 * constructs the Supabase repository explicitly for this run.
 *
 * Usage:
 *   NODE_USE_ENV_PROXY=1 HTTPS_PROXY=... npx tsx scripts/run-tender-discovery.ts --brand=soley-b2b --max=50 --gdelt=5
 */
import { loadEnvFiles } from "./lib/load-env";

async function main() {
  loadEnvFiles();
  const args = new Map(process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)=(.*)$/);
    return m ? [m[1]!, m[2]!] : [a.replace(/^--/, ""), "true"];
  }));
  const brandSlug = args.get("brand") ?? "soley-b2b";
  const maxRecords = Math.min(Number(args.get("max") ?? 50), 200);
  const gdeltCompanies = Math.min(Number(args.get("gdelt") ?? 0), 20);
  const driver = args.get("driver") ?? "supabase";

  const { runTenderDiscovery } = await import("../src/server/tenders/router");
  const { runGdeltMonitor } = await import("../src/server/signals/gdelt");

  let repo;
  if (driver === "sqlite") {
    // Local dev validation: use the app's default repository factory
    // (DATABASE_DRIVER=sqlite + SQLITE_PATH from env / defaults).
    const { getRepository } = await import("../src/server/db/index");
    repo = getRepository();
  } else {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !serviceKey) throw new Error("Supabase env vars missing");
    const { SupabaseRepository } = await import("../src/server/db/supabase");
    repo = new SupabaseRepository(url, serviceKey);
  }
  const brand = (await repo.listBrands()).find((b) => b.slug === brandSlug);
  if (!brand) throw new Error(`brand ${brandSlug} not found`);

  const startedAt = new Date().toISOString();
  console.log(`[run] brand=${brand.name} maxRecords/provider=${maxRecords} gdeltCompanies=${gdeltCompanies} (free mode)`);

  const tenderSummary = await runTenderDiscovery(repo, brand, { maxRecordsPerProvider: maxRecords });
  console.log("[tender-summary]", JSON.stringify(tenderSummary, null, 1));

  let gdeltSummary = null;
  if (gdeltCompanies > 0) {
    gdeltSummary = await runGdeltMonitor(repo, brand, { companyLimit: gdeltCompanies, maxArticlesPerCompany: 10 });
    console.log("[gdelt-summary]", JSON.stringify(gdeltSummary, null, 1));
  }

  const attempts = await repo.listProviderAttempts(brand.id, { limit: 100 });
  const fresh = attempts.items.filter((a) => a.createdAt >= startedAt);
  console.log(`[attempts this run] ${fresh.length}`);
  for (const a of fresh) {
    console.log(`  ${a.provider} ${a.status} results=${a.results} cost=$${(a.costCents / 100).toFixed(2)} ${a.error ?? ""}`);
  }

  const spend = await repo.getMonthlySpendCents();
  console.log(`[monthly spend] $${(spend / 100).toFixed(2)}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
