/**
 * Deep post-migration integrity verification (Master Brief step 5).
 * Compares SQLite vs Supabase field-by-field where it matters:
 *  - per-brand status distribution
 *  - notes preserved (count + sample hash)
 *  - fit scores / confidence equality (all 153 brand_companies)
 *  - evidence row counts per company (sample of 15)
 *  - source URLs preserved (total + sample)
 *  - original timestamps preserved (sample)
 * Exits non-zero on any mismatch. Read-only against both databases.
 */
import { DatabaseSync } from "node:sqlite";
import { loadEnvFiles } from "./lib/load-env";

type Row = Record<string, unknown>;

async function main() {
  loadEnvFiles();
  const db = new DatabaseSync(process.env.SQLITE_PATH ?? ".data/sales-engine.db", { readOnly: true });
  const { createClient } = await import("@supabase/supabase-js");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });

  let failures = 0;
  const check = (label: string, ok: boolean, detail = "") => {
    console.log(`  ${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
    if (!ok) failures++;
  };

  // Brand id map (sqlite id → supabase id via slug).
  const slBrands = db.prepare("SELECT id, slug FROM brands").all() as Row[];
  const { data: sbBrands } = await sb.from("brands").select("id, slug");
  const idMap = new Map(slBrands.map((b) => [b.id as string, (sbBrands ?? []).find((x) => x.slug === b.slug)?.id as string]));

  // 1. Status distribution per brand.
  console.log("\n1. Status distribution per brand");
  for (const b of slBrands) {
    const slDist = db.prepare("SELECT status, COUNT(*) c FROM brand_companies WHERE brand_id = ? GROUP BY status ORDER BY status").all(b.id as string) as Row[];
    const { data: sbBcs } = await sb.from("brand_companies").select("status").eq("brand_id", idMap.get(b.id as string)!);
    const sbDist = new Map<string, number>();
    for (const r of sbBcs ?? []) sbDist.set(r.status, (sbDist.get(r.status) ?? 0) + 1);
    const match = slDist.every((r) => sbDist.get(r.status as string) === (r.c as number));
    check(`${b.slug} statuses`, match, slDist.map((r) => `${r.status}=${r.c}`).join(" "));
  }

  // 2. All brand_companies fields equal (status, fit, confidence, notes).
  console.log("\n2. brand_companies field equality (all 153)");
  const slBcs = db.prepare("SELECT * FROM brand_companies").all() as Row[];
  const { data: sbBcsAll } = await sb.from("brand_companies").select("*");
  const sbKey = new Map((sbBcsAll ?? []).map((r) => [`${r.brand_id}|${r.company_id}`, r]));
  let bcMismatch = 0;
  for (const r of slBcs) {
    const k = `${idMap.get(r.brand_id as string)}|${r.company_id}`;
    const s = sbKey.get(k);
    if (!s) { bcMismatch++; continue; }
    if (s.status !== r.status) bcMismatch++;
    else if (Number(s.fit_score ?? -1) !== Number((r.fit_score as number) ?? -1)) bcMismatch++;
    else if (Number(s.confidence ?? -1) !== Number((r.confidence as number) ?? -1)) bcMismatch++;
    else if ((s.notes ?? null) !== (r.notes ?? null)) bcMismatch++;
  }
  check("status/fit/confidence/notes identical", bcMismatch === 0, `${slBcs.length} compared, ${bcMismatch} mismatches`);

  // 3. Notes preserved.
  console.log("\n3. Notes preserved");
  const slNotes = (db.prepare("SELECT COUNT(*) c FROM brand_companies WHERE notes IS NOT NULL AND notes != ''").get() as Row).c as number;
  const { data: sbNotesRows } = await sb.from("brand_companies").select("brand_id").not("notes", "is", null).neq("notes", "");
  check("non-empty notes count", (sbNotesRows ?? []).length === slNotes, `sqlite=${slNotes} supabase=${(sbNotesRows ?? []).length}`);

  // 4. Evidence counts per company (sample 15).
  console.log("\n4. Evidence counts per company (sample)");
  const sample = db.prepare("SELECT id, display_name FROM companies ORDER BY RANDOM() LIMIT 15").all() as Row[];
  let evMismatch = 0;
  for (const c of sample) {
    const sl = (db.prepare("SELECT COUNT(*) c FROM company_evidence WHERE company_id = ?").get(c.id as string) as Row).c as number;
    const { count } = await sb.from("company_evidence").select("*", { count: "exact", head: true }).eq("company_id", c.id as string);
    if (count !== sl) evMismatch++;
  }
  check("evidence counts match", evMismatch === 0, `${sample.length} companies sampled, ${evMismatch} mismatches`);

  // 5. Source URLs preserved.
  console.log("\n5. Sources preserved");
  const slSrc = (db.prepare("SELECT COUNT(*) c FROM sources WHERE source_url IS NOT NULL").get() as Row).c as number;
  const { count: sbSrc } = await sb.from("sources").select("*", { count: "exact", head: true }).not("source_url", "is", null);
  check("source URLs count", sbSrc === slSrc, `sqlite=${slSrc} supabase=${sbSrc}`);

  // 6. Timestamps preserved (sample).
  console.log("\n6. Original timestamps preserved (sample)");
  const tsSample = db.prepare("SELECT id, created_at FROM companies ORDER BY RANDOM() LIMIT 10").all() as Row[];
  let tsMismatch = 0;
  for (const c of tsSample) {
    const { data } = await sb.from("companies").select("created_at").eq("id", c.id as string).single();
    const sbTs = new Date(data?.created_at).toISOString();
    const slTs = new Date(c.created_at as string).toISOString();
    if (sbTs.slice(0, 19) !== slTs.slice(0, 19)) tsMismatch++; // compare to the second
  }
  check("created_at preserved", tsMismatch === 0, `${tsSample.length} sampled, ${tsMismatch} mismatches`);

  // 7. Audit history counts per entity type.
  console.log("\n7. Audit history preserved");
  const slAudit = (db.prepare("SELECT COUNT(*) c FROM audit_events").get() as Row).c as number;
  const { count: sbAudit } = await sb.from("audit_events").select("*", { count: "exact", head: true });
  check("audit_events count", sbAudit === slAudit, `sqlite=${slAudit} supabase=${sbAudit}`);

  db.close();
  console.log(failures === 0 ? "\nINTEGRITY VERIFICATION PASSED" : `\n${failures} CHECKS FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
