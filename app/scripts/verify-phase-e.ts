/** Phase E live DB verification — read-only counts against Supabase. */
import { loadEnvFiles } from "./lib/load-env";

async function main() {
  loadEnvFiles();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  const { createClient } = await import("@supabase/supabase-js");
  const sb = createClient(url, key, { auth: { persistSession: false } });

  const count = async (table: string, q?: (x: any) => any) => {
    let query = sb.from(table).select("id", { count: "exact", head: true });
    if (q) query = q(query);
    const { count: c, error } = await query;
    if (error) return `ERR:${error.message}`;
    return c;
  };

  console.log("tenders total:", await count("tenders"));
  console.log("tenders by portal:", await sb.from("tenders").select("portal").then(({ data }) => {
    const m: Record<string, number> = {};
    for (const r of data ?? []) m[r.portal] = (m[r.portal] ?? 0) + 1;
    return m;
  }));
  console.log("tender_brand_relevance rows:", await count("tender_brand_relevance"));
  console.log("relevant (non-null) by brand:");
  const { data: rel } = await sb.from("tender_brand_relevance")
    .select("brand_id, relevance, brands(slug)")
    .not("relevance", "is", null);
  const byBrand: Record<string, Record<string, number>> = {};
  for (const r of rel ?? []) {
    const slug = (r as any).brands?.slug ?? r.brand_id;
    byBrand[slug] = byBrand[slug] ?? {};
    byBrand[slug][r.relevance] = (byBrand[slug][r.relevance] ?? 0) + 1;
  }
  console.log(JSON.stringify(byBrand, null, 1));

  console.log("tender signals:", await count("signals", (q) => q.eq("category", "government_tender")));
  console.log("tender_portal sources:", await count("sources", (q) => q.eq("source_type", "tender_portal")));
  console.log("tender evidence:", await count("evidence", (q) => q.eq("claim_type", "tender_issued")));

  const { data: sample } = await sb.from("tenders")
    .select("portal, tender_ref, title, procuring_entity, country, closing_at, tender_url")
    .order("created_at", { ascending: false }).limit(5);
  console.log("sample tenders:", JSON.stringify(sample, null, 1));

  // Integrity: pre-Phase-E data intact
  console.log("companies:", await count("companies"));
  console.log("contacts:", await count("contacts"));
  console.log("monthly spend cents:", (await sb.from("provider_attempts").select("cost_cents").gte("created_at", new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString())).data?.reduce((s, r) => s + (r.cost_cents ?? 0), 0));
}

main().catch((e) => { console.error(e); process.exit(1); });
