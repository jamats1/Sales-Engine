/**
 * Post-merge verification (read-only):
 *  1. Every table created by migrations 0001–0011 exists in live Supabase
 *     with RLS enabled (table list parsed from the migration SQL itself).
 *  2. Production data counts (companies, contacts, tender relevance).
 *  3. Total provider spend from provider_attempts (must be $0).
 * Never prints credentials. SUPABASE_DB_URL comes from .env.local.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { loadEnvFiles } from "./lib/load-env";

const MIGRATIONS = [
  "0001_init.sql", "0002_commercial_intelligence.sql", "0003_provider_engine.sql",
  "0004_contact_attribution.sql", "0005_procurement_intelligence.sql",
  "0006_supplier_registration.sql", "0007_coverage_document_delete_fix.sql",
  "0008_award_intelligence.sql", "0009_commercial_pipeline.sql",
  "0010_corporate_registration.sql", "0011_manufacturer_matching.sql",
];

async function main() {
  loadEnvFiles();
  const dbUrl = process.env.SUPABASE_DB_URL;
  if (!dbUrl) { console.error("SUPABASE_DB_URL is not set"); process.exit(1); }
  const { Client } = await import("pg");
  const client = new Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();

  const root = path.resolve(__dirname, "../..");
  let allOk = true;
  console.log("== Migration table verification (live Supabase) ==");
  for (const file of MIGRATIONS) {
    const sql = readFileSync(path.join(root, "supabase/migrations", file), "utf8");
    const tables = [...sql.matchAll(/create table if not exists\s+([\w.]+)/gi)]
      .map((m) => m[1]!.replace(/^public\./, ""));
    if (tables.length === 0) { console.log(`${file}: (no new tables — constraint/column migration)`); continue; }
    for (const t of tables) {
      const r = await client.query<{ rowsecurity: boolean }>(
        `select rowsecurity from pg_tables where schemaname = 'public' and tablename = $1`, [t]);
      if (r.rows.length === 0) { console.log(`${file}: MISSING TABLE ${t}`); allOk = false; }
      else if (!r.rows[0]!.rowsecurity) { console.log(`${file}: ${t} exists but RLS DISABLED`); allOk = false; }
      else console.log(`${file}: ${t} OK (RLS enabled)`);
    }
  }

  console.log("\n== Production data counts ==");
  for (const t of ["companies", "contacts", "tender_brand_relevance", "contract_awards", "commercial_opportunities", "supplier_matches"]) {
    const r = await client.query<{ n: string }>(`select count(*)::text as n from ${t}`);
    console.log(`${t}: ${r.rows[0]!.n}`);
  }
  const spend = await client.query<{ cents: string | null }>(
    `select coalesce(sum(cost_cents),0)::text as cents from provider_attempts`);
  console.log(`\nTotal provider spend: $${(Number(spend.rows[0]!.cents) / 100).toFixed(2)}`);

  console.log(allOk ? "\nMIGRATION VERIFICATION: PASS" : "\nMIGRATION VERIFICATION: FAIL");
  await client.end();
  process.exit(allOk ? 0 : 1);
}

main().catch((err) => { console.error(err instanceof Error ? err.message : err); process.exit(1); });
