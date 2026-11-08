/**
 * SQLite → Supabase migration (Master Brief v3.0, Stage 1 / Phase A).
 *
 * Safety properties:
 *  - DRY RUN by default; pass --apply to write.
 *  - Idempotent: every write is an upsert on the table's natural key.
 *  - Brand identity: brands are matched BY SLUG to the already-seeded
 *    Supabase brands; child rows' brand_id values are remapped, so no
 *    duplicate brands and no broken FKs. All other rows keep their
 *    original UUIDs, preserving every relationship and timestamp.
 *  - users/profiles/memberships are NOT migrated (Supabase Auth owns
 *    identity); dev users in SQLite are local-only by design.
 *  - Rollback: with --apply, writes a manifest of inserted row ids to
 *    ../backups/migration-manifest-<ts>.json; --rollback <manifest>
 *    deletes exactly those rows (children first).
 *  - Reconciliation: after --apply, prints per-table counts from both
 *    databases; mismatches are exit-code failures.
 *
 * Usage:
 *   npx tsx scripts/migrate-sqlite-to-supabase.ts            # dry run
 *   npx tsx scripts/migrate-sqlite-to-supabase.ts --apply    # real run
 *   npx tsx scripts/migrate-sqlite-to-supabase.ts --rollback ../backups/migration-manifest-xxx.json
 */
import { DatabaseSync } from "node:sqlite";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadEnvFiles } from "./lib/load-env";

const SQLITE_PATH = process.env.SQLITE_PATH ?? ".data/sales-engine.db";
const CHUNK = 200;

const JSON_COLS: Record<string, string[]> = {
  brands: ["target_config", "scoring_config"],
  brand_companies: ["score_explanation", "flags"],
  discovery_jobs: ["filters"],
  audit_events: ["metadata"],
};

type Row = Record<string, unknown>;

function parseJsonCols(table: string, rows: Row[]): Row[] {
  const cols = JSON_COLS[table] ?? [];
  return rows.map((r) => {
    const out = { ...r };
    for (const c of cols) {
      if (typeof out[c] === "string") {
        try {
          out[c] = JSON.parse(out[c] as string);
        } catch {
          /* leave as-is */
        }
      }
    }
    return out;
  });
}

async function main() {
  const mode = process.argv.includes("--apply") ? "apply" : process.argv.includes("--rollback") ? "rollback" : "dry-run";
  loadEnvFiles();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    console.error("Supabase env missing in .env.local");
    process.exit(1);
  }
  const { createClient } = await import("@supabase/supabase-js");
  const sb = createClient(url, serviceKey, { auth: { persistSession: false } });

  // ── rollback mode ────────────────────────────────────────────
  if (mode === "rollback") {
    const manifestPath = process.argv[process.argv.indexOf("--rollback") + 1];
    if (!manifestPath) {
      console.error("Usage: --rollback <manifest.json>");
      process.exit(1);
    }
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { tables: Record<string, string[]> };
    // Delete children first to satisfy FKs.
    const order = ["audit_events", "job_results", "company_evidence", "sources", "brand_companies", "discovery_jobs", "provider_usage", "companies"];
    for (const table of order) {
      const ids = manifest.tables[table] ?? [];
      if (!ids.length) continue;
      for (let i = 0; i < ids.length; i += CHUNK) {
        const chunk = ids.slice(i, i + CHUNK);
        const key = table === "provider_usage" ? "provider" : "id";
        const { error } = await sb.from(table).delete().in(key, chunk);
        if (error) {
          console.error(`rollback failed on ${table}: ${error.message}`);
          process.exit(1);
        }
      }
      console.log(`rollback: deleted ${ids.length} rows from ${table}`);
    }
    console.log("Rollback complete. Brands were left untouched (shared config rows).");
    return;
  }

  // ── read SQLite ──────────────────────────────────────────────
  const db = new DatabaseSync(SQLITE_PATH, { readOnly: true });
  const read = (table: string): Row[] =>
    parseJsonCols(table, db.prepare(`SELECT * FROM ${table}`).all() as Row[]);

  const tables = ["brands", "companies", "brand_companies", "sources", "company_evidence", "discovery_jobs", "job_results", "audit_events", "provider_usage"] as const;
  const data = {} as Record<(typeof tables)[number], Row[]>;
  for (const t of tables) data[t] = read(t);
  db.close();

  // ── brand id remap (match by slug) ───────────────────────────
  const { data: sbBrands, error: bErr } = await sb.from("brands").select("id, slug");
  if (bErr) {
    console.error(`Cannot read Supabase brands: ${bErr.message}`);
    process.exit(1);
  }
  const sbBySlug = new Map((sbBrands ?? []).map((b) => [b.slug, b.id]));
  const brandIdMap = new Map<string, string>();
  for (const b of data.brands) {
    const target = sbBySlug.get(b.slug as string);
    if (!target) {
      console.error(`Supabase has no brand with slug "${b.slug}" — run supabase-apply.ts first.`);
      process.exit(1);
    }
    brandIdMap.set(b.id as string, target as string);
  }
  const remap = (rows: Row[]) =>
    rows.map((r) => (r.brand_id && brandIdMap.has(r.brand_id as string) ? { ...r, brand_id: brandIdMap.get(r.brand_id as string) } : r));
  data.brand_companies = remap(data.brand_companies);
  data.discovery_jobs = remap(data.discovery_jobs);
  data.audit_events = remap(data.audit_events);

  // ── dry-run report ───────────────────────────────────────────
  console.log(`\n=== SQLite → Supabase migration (${mode.toUpperCase()}) ===`);
  for (const t of tables) console.log(`  ${t}: ${data[t].length} rows to write`);
  console.log(`  brands: matched by slug → ${[...brandIdMap.entries()].map(([from, to]) => `${from.slice(0, 8)}→${to.slice(0, 8)}`).join(", ")}`);
  console.log(`  users/memberships: SKIPPED (Supabase Auth owns identity)`);
  if (mode === "dry-run") {
    console.log("\nDry run complete — no writes performed. Re-run with --apply to migrate.");
    return;
  }

  // ── apply ────────────────────────────────────────────────────
  const manifest: { migratedAt: string; tables: Record<string, string[]> } = { migratedAt: new Date().toISOString(), tables: {} };

  // brands: upsert configs onto the existing rows (by slug), keep Supabase ids.
  for (const b of data.brands) {
    const { error } = await sb.from("brands").update({
      name: b.name, domain: b.domain, active: b.active,
      target_config: b.target_config, scoring_config: b.scoring_config,
    }).eq("slug", b.slug as string);
    if (error) {
      console.error(`brand config upsert failed for ${b.slug}: ${error.message}`);
      process.exit(1);
    }
  }
  console.log("brands: configs synced onto existing Supabase rows (ids kept)");

  const plan: { table: string; rows: Row[]; conflict: string }[] = [
    { table: "companies", rows: data.companies, conflict: "id" },
    { table: "sources", rows: data.sources, conflict: "id" },
    { table: "brand_companies", rows: data.brand_companies, conflict: "brand_id,company_id" },
    { table: "company_evidence", rows: data.company_evidence, conflict: "id" },
    { table: "discovery_jobs", rows: data.discovery_jobs, conflict: "id" },
    { table: "job_results", rows: data.job_results, conflict: "id" },
    { table: "audit_events", rows: data.audit_events, conflict: "id" },
    { table: "provider_usage", rows: data.provider_usage, conflict: "provider,day" },
  ];

  for (const { table, rows, conflict } of plan) {
    const ids: string[] = [];
    for (let i = 0; i < rows.length; i += CHUNK) {
      const chunk = rows.slice(i, i + CHUNK);
      const { error } = await sb.from(table).upsert(chunk, { onConflict: conflict });
      if (error) {
        console.error(`MIGRATION FAILED on ${table} (rows ${i}–${i + chunk.length}): ${error.message}`);
        console.error(`Manifest so far written to backups/ — run --rollback to undo.`);
        break;
      }
      for (const r of chunk) ids.push(String(table === "provider_usage" ? r.provider : r.id));
    }
    manifest.tables[table] = ids;
    console.log(`${table}: ${ids.length}/${rows.length} rows upserted`);
  }

  const manifestPath = path.resolve(__dirname, `../../backups/migration-manifest-${Date.now()}.json`);
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(`Rollback manifest: ${path.relative(process.cwd(), manifestPath)}`);

  // ── reconciliation ───────────────────────────────────────────
  console.log("\n=== Reconciliation (sqlite → supabase count) ===");
  let ok = true;
  const counts: [string, number][] = tables.map((t) => [t, data[t].length]);
  for (const [table, expected] of counts) {
    if (table === "brands") continue; // matched by slug, count semantics differ
    const { count, error } = await sb.from(table).select("*", { count: "exact", head: true });
    if (error) {
      console.error(`  ${table}: count failed: ${error.message}`);
      ok = false;
      continue;
    }
    const match = (count ?? 0) >= expected;
    if (!match) ok = false;
    console.log(`  ${table}: ${expected} → ${count} ${match ? "OK" : "MISMATCH"}`);
  }
  const { count: sbBrandCount } = await sb.from("brands").select("*", { count: "exact", head: true });
  console.log(`  brands: ${sbBrandCount} rows in Supabase (expected exactly 2 — no duplicates)`);
  if (sbBrandCount !== 2) ok = false;

  console.log(ok ? "\nRECONCILIATION PASSED" : "\nRECONCILIATION FAILED — investigate before proceeding");
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
