/** FIX 5 evidence: mark two live relevance rows as human-decided, run a real
 *  discovery rerun, verify the decisions survive, then restore them to "new". */
import { loadEnvFiles } from "./lib/load-env";

async function main() {
  loadEnvFiles();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  const { createClient } = await import("@supabase/supabase-js");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const { SupabaseRepository } = await import("../src/server/db/supabase");
  const { runTenderDiscovery } = await import("../src/server/tenders/router");
  const repo = new SupabaseRepository(url, key);
  const soley = (await repo.listBrands()).find((b) => b.slug === "soley-b2b")!;

  // Pick two existing relevance rows and simulate human decisions.
  const { data: rows } = await sb.from("tender_brand_relevance")
    .select("id, status, tenders(title)").eq("brand_id", soley.id).not("relevance", "is", null).limit(2);
  if (!rows || rows.length < 2) throw new Error("not enough relevance rows");
  const [r1, r2] = rows;
  await repo.setTenderRelevanceStatus(soley.id, r1!.id, "accepted");
  await repo.setTenderRelevanceStatus(soley.id, r2!.id, "dismissed");
  console.log("marked:", r1!.id.slice(0, 8), "accepted |", r2!.id.slice(0, 8), "dismissed");
  console.log("  tenders:", (r1 as any).tenders?.title?.slice(0, 60), "||", (r2 as any).tenders?.title?.slice(0, 60));

  // Real discovery rerun against the live portals.
  const summary = await runTenderDiscovery(repo, soley, { maxRecordsPerProvider: 15 });
  console.log("[rerun]", JSON.stringify(summary));

  const after1 = await sb.from("tender_brand_relevance").select("status").eq("id", r1!.id).single();
  const after2 = await sb.from("tender_brand_relevance").select("status").eq("id", r2!.id).single();
  console.log("after rerun:", after1.data?.status, "|", after2.data?.status);
  const preserved = after1.data?.status === "accepted" && after2.data?.status === "dismissed";
  console.log(preserved ? "PRESERVED ✓" : "RESET ✗");

  // Restore neutral state (these were simulated decisions, not real human review).
  await repo.setTenderRelevanceStatus(soley.id, r1!.id, "new");
  await repo.setTenderRelevanceStatus(soley.id, r2!.id, "new");
  console.log("restored both rows to 'new'");

  const spend = await repo.getMonthlySpendCents();
  console.log(`monthly spend: $${(spend / 100).toFixed(2)}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
