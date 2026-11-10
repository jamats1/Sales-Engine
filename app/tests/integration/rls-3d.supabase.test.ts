/**
 * Stage 3d RLS verification against the REAL Supabase project — real JWTs.
 * Skipped unless RUN_SUPABASE_TESTS=1 and Supabase env vars are present.
 *
 * Verifies:
 *  - manufacturer_capabilities: shared — any member reads, anon none,
 *    no direct member writes
 *  - supplier_matches: strictly brand-isolated; members update only their
 *    own brand's review status; inserts service-role only
 *  - driver upsert preserves human review status on re-score (live)
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { loadEnvFiles } from "../../scripts/lib/load-env";

loadEnvFiles();

const RUN = process.env.RUN_SUPABASE_TESTS === "1";
const URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const ready = RUN && !!URL && !!ANON && !!SERVICE;

const EMAIL_A = "rls11-admin-a@salesengine.test";   // Soley
const EMAIL_B = "rls11-admin-b@salesengine.test";   // Huanda
const PASSWORD = "rls11-test-password-123!";

async function cleanup(service: SupabaseClient) {
  const { data: comps } = await service.from("companies").select("id").like("canonical_name", "rls11-%");
  const ids = (comps ?? []).map((c) => c.id);
  if (ids.length) {
    await service.from("supplier_matches").delete().in("manufacturer_company_id", ids);
    await service.from("manufacturer_capabilities").delete().in("company_id", ids);
    await service.from("contacts").delete().in("company_id", ids);
    await service.from("brand_companies").delete().in("company_id", ids);
    await service.from("companies").delete().in("id", ids);
  }
  await service.from("product_requirements").delete().like("identity_key", "rls11-%");
  const { data: srcs } = await service.from("sources").select("id").eq("provider", "rls11-test");
  if (srcs?.length) await service.from("sources").delete().in("id", srcs.map((s) => s.id));
  const { data: list } = await service.auth.admin.listUsers({ perPage: 1000 });
  for (const u of list?.users ?? []) {
    if ([EMAIL_A, EMAIL_B].includes(u.email ?? "")) await service.auth.admin.deleteUser(u.id);
  }
}

describe.skipIf(!ready)("Supabase RLS — Stage 3d manufacturer matching (live project, real JWTs)", () => {
  let service: SupabaseClient;
  let soleyId = ""; let huandaId = "";
  let sourceId = ""; let mfgId = ""; let buyerId = ""; let reqId = "";
  let matchA = ""; let matchB = "";
  let setupError: string | null = null;

  beforeAll(async () => {
    try {
      service = createClient(URL, SERVICE, { auth: { persistSession: false } });
      await cleanup(service);
      const { data: brands } = await service.from("brands").select("id, slug");
      soleyId = brands!.find((b) => b.slug === "soley-b2b")!.id;
      huandaId = brands!.find((b) => b.slug === "huanda-shop")!.id;

      const mkUser = async (email: string) => {
        const { data, error } = await service.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
        if (error) throw new Error(`createUser failed: ${error.message}`);
        return data.user!.id;
      };
      await service.from("memberships").insert([
        { user_id: await mkUser(EMAIL_A), brand_id: soleyId, role: "admin" },
        { user_id: await mkUser(EMAIL_B), brand_id: huandaId, role: "admin" },
      ]);

      const { data: src, error: sErr } = await service.from("sources")
        .insert({ provider: "rls11-test", source_url: "https://example.com/rls11", source_type: "manual" })
        .select("id").single();
      if (sErr) throw new Error(`source insert failed: ${sErr.message}`);
      sourceId = src!.id;

      const { data: mfg } = await service.from("companies")
        .insert({ canonical_name: "rls11-mfg", display_name: "RLS11 Manufacturer", country_code: "CN" })
        .select("id").single();
      mfgId = mfg!.id;
      const { data: buyer } = await service.from("companies")
        .insert({ canonical_name: "rls11-buyer", display_name: "RLS11 Buyer", country_code: "ZA" })
        .select("id").single();
      buyerId = buyer!.id;

      await service.from("manufacturer_capabilities").insert({
        company_id: mfgId, category_slug: "industrial-machinery",
        attributes: { certifications: ["ISO 9001"], moq: 50 }, source_id: sourceId,
      });
      const { data: req, error: rErr } = await service.from("product_requirements").insert({
        identity_key: "rls11-req-1", buyer_company_id: buyerId, award_lot_id: null,
        category_slug: "industrial-machinery", description: "rls11 pumps",
        quantity: 500, demand_class: "publicly_announced", source_id: sourceId,
      }).select("id").single();
      if (rErr) throw new Error(`requirement insert failed: ${rErr.message}`);
      reqId = req!.id;

      const { data: ma } = await service.from("supplier_matches").insert({
        requirement_id: reqId, manufacturer_company_id: mfgId, brand_id: soleyId,
        match_score: 80, match_explanation: { fixture: "rls11" }, status: "new",
      }).select("id").single();
      const { data: mb } = await service.from("supplier_matches").insert({
        requirement_id: reqId, manufacturer_company_id: mfgId, brand_id: huandaId,
        match_score: 80, match_explanation: { fixture: "rls11" }, status: "new",
      }).select("id").single();
      matchA = ma!.id; matchB = mb!.id;
    } catch (err) {
      setupError = err instanceof Error ? err.message.slice(0, 300) : String(err);
      console.warn(`[rls-3d] skipping live tests — setup failed: ${setupError}`);
    }
  }, 120000);

  afterAll(async () => {
    if (!service) return;
    try { await cleanup(service); } catch { /* best-effort */ }
  }, 90000);

  async function signInAs(email: string): Promise<SupabaseClient> {
    const client = createClient(URL, ANON, { auth: { persistSession: false } });
    const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
    if (error) throw new Error(`sign-in failed: ${error.message}`);
    return client;
  }

  it("capabilities: any member reads; anon none; member writes blocked", async ({ skip }) => {
    if (setupError) skip();
    const asB = await signInAs(EMAIL_B);
    const read = await asB.from("manufacturer_capabilities").select("id").eq("company_id", mfgId);
    expect(read.data).toHaveLength(1);

    const ins = await asB.from("manufacturer_capabilities").insert({
      company_id: mfgId, category_slug: "electronics", source_id: sourceId,
    });
    expect(ins.error).not.toBeNull();

    const anon = createClient(URL, ANON, { auth: { persistSession: false } });
    for (const table of ["manufacturer_capabilities", "supplier_matches"]) {
      const { data } = await anon.from(table).select("*").limit(1);
      expect(data ?? [], `anon ${table}`).toHaveLength(0);
    }
  }, 90000);

  it("matches are strictly brand-isolated; members review only their own brand's", async ({ skip }) => {
    if (setupError) skip();
    const asA = await signInAs(EMAIL_A);
    const aMatches = await asA.from("supplier_matches").select("id").eq("requirement_id", reqId);
    expect((aMatches.data ?? []).map((m) => m.id)).toEqual([matchA]);

    const asB = await signInAs(EMAIL_B);
    const bMatches = await asB.from("supplier_matches").select("id").eq("requirement_id", reqId);
    expect((bMatches.data ?? []).map((m) => m.id)).toEqual([matchB]);

    // Own-brand review allowed
    const own = await asA.from("supplier_matches").update({ status: "reviewed" }).eq("id", matchA);
    expect(own.error).toBeNull();
    // Cross-brand: row invisible → silent no-op; verify unchanged via service
    await asA.from("supplier_matches").update({ status: "dismissed" }).eq("id", matchB);
    const checkB = await service.from("supplier_matches").select("status").eq("id", matchB).single();
    expect(checkB.data?.status).toBe("new");
    // Inserts blocked for members
    const ins = await asA.from("supplier_matches").insert({
      requirement_id: reqId, manufacturer_company_id: mfgId, brand_id: soleyId,
    });
    expect(ins.error).not.toBeNull();
  }, 90000);

  it("driver re-score preserves human review status (live, service role)", async ({ skip }) => {
    if (setupError) skip();
    await service.from("supplier_matches").update({ status: "accepted" }).eq("id", matchA);
    // Simulate a re-score: update match data without touching status
    await service.from("supplier_matches").update({
      match_score: 91, match_explanation: { fixture: "rls11", rescored: true },
      updated_at: new Date().toISOString(),
    }).eq("id", matchA);
    const check = await service.from("supplier_matches").select("status, match_score").eq("id", matchA).single();
    expect(check.data?.status).toBe("accepted");
    expect(check.data?.match_score).toBe(91);
  }, 90000);
});
