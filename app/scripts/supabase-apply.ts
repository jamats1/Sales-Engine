/**
 * Apply Supabase migrations + seed over a direct Postgres connection.
 * Usage:
 *   SUPABASE_DB_URL=postgres://postgres.<ref>:<password>@aws-...pooler.supabase.com:5432/postgres \
 *   npx tsx scripts/supabase-apply.ts
 * (SUPABASE_DB_URL can also live in .env.local — it is never committed.)
 * Idempotent: migration uses `if not exists`, seed uses `on conflict`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { loadEnvFiles } from "./lib/load-env";

async function main() {
  loadEnvFiles();
  const dbUrl = process.env.SUPABASE_DB_URL;
  if (!dbUrl) {
    console.error("SUPABASE_DB_URL is not set. See docs/SUPABASE_SETUP.md.");
    process.exit(1);
  }
  const { Client } = await import("pg");
  const client = new Client({
    connectionString: dbUrl,
    ssl: { rejectUnauthorized: false }, // Supabase pooler uses a managed CA chain
  });
  await client.connect();
  console.log("Connected to Supabase Postgres.");

  const root = path.resolve(__dirname, "../.."); // workspace root
  const files = [
    path.join(root, "supabase/migrations/0001_init.sql"),
    path.join(root, "supabase/migrations/0002_commercial_intelligence.sql"),
    path.join(root, "supabase/migrations/0003_provider_engine.sql"),
    path.join(root, "supabase/migrations/0004_contact_attribution.sql"),
    path.join(root, "supabase/migrations/0005_procurement_intelligence.sql"),
    path.join(root, "supabase/migrations/0006_supplier_registration.sql"),
    path.join(root, "supabase/migrations/0007_coverage_document_delete_fix.sql"),
    path.join(root, "supabase/migrations/0008_award_intelligence.sql"),
    path.join(root, "supabase/migrations/0009_commercial_pipeline.sql"),
    path.join(root, "supabase/migrations/0010_corporate_registration.sql"),
    path.join(root, "supabase/migrations/0011_manufacturer_matching.sql"),
    path.join(root, "supabase/seed.sql"),
  ];
  for (const f of files) {
    const sql = readFileSync(f, "utf8");
    console.log(`Applying ${path.basename(f)} (${sql.length} chars)…`);
    await client.query("begin");
    try {
      await client.query(sql);
      await client.query("commit");
      console.log(`  OK`);
    } catch (err) {
      await client.query("rollback");
      console.error(`  FAILED: ${err instanceof Error ? err.message : String(err)}`);
      process.exitCode = 1;
      break;
    }
  }

  // Verification: tables + RLS state.
  const tables = await client.query<{ tablename: string; rowsecurity: boolean }>(
    `select tablename, rowsecurity from pg_tables where schemaname = 'public' order by tablename`,
  );
  console.log("\nPublic tables and RLS state:");
  for (const t of tables.rows) console.log(`  ${t.tablename}: RLS ${t.rowsecurity ? "ENABLED" : "DISABLED"}`);
  const brands = await client.query<{ slug: string }>(`select slug from brands order by slug`);
  console.log(`Brands seeded: ${brands.rows.map((b) => b.slug).join(", ") || "(none)"}`);

  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
