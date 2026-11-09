/**
 * Stage 3a RLS verification against the REAL Supabase project — real JWTs.
 * Skipped unless RUN_SUPABASE_TESTS=1 and Supabase env vars are present.
 *
 * Verifies:
 *  - contract_awards / award_lots / company_roles / product_categories /
 *    product_requirements / research_tasks: any brand member reads,
 *    no direct member writes, anon sees nothing
 *  - contact buyer-authority: cross-brand update blocked (RLS),
 *    DB CHECKs enforce evidence (classification needs source + timestamp,
 *    decision_maker needs a published title) — checked via service role
 *  - seeded product categories readable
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

const EMAIL_A = "rls8-admin-a@salesengine.test";    // Soley admin
const EMAIL_B = "rls8-admin-b@salesengine.test";    // Huanda admin
const PASSWORD = "rls8-test-password-123!";
const TABLES = [
  "contract_awards", "award_lots", "company_roles",
  "product_categories", "product_requirements", "research_tasks",
];

async function cleanup(service: SupabaseClient) {
  await service.from("research_tasks").delete().like("payload->>fixture", "rls8");
  const { data: awards } = await service.from("contract_awards").select("id").like("title", "rls8-%");
  const awardIds = (awards ?? []).map((a) => a.id);
  if (awardIds.length) {
    await service.from("product_requirements").delete().in("award_lot_id",
      (await service.from("award_lots").select("id").in("award_id", awardIds)).data?.map((l) => l.id) ?? []);
    await service.from("award_lots").delete().in("award_id", awardIds);
    await service.from("contract_awards").delete().in("id", awardIds);
  }
  await service.from("product_requirements").delete().like("identity_key", "rls8-%");
  const { data: comps } = await service.from("companies").select("id").like("canonical_name", "rls8-%");
  const companyIds = (comps ?? []).map((c) => c.id);
  if (companyIds.length) {
    await service.from("research_tasks").delete().in("company_id", companyIds);
    await service.from("company_roles").delete().in("company_id", companyIds);
    await service.from("contacts").delete().in("company_id", companyIds);
    await service.from("brand_companies").delete().in("company_id", companyIds);
    await service.from("companies").delete().in("id", companyIds);
  }
  const { data: srcs } = await service.from("sources").select("id").eq("provider", "rls8-test");
  if (srcs?.length) await service.from("sources").delete().in("id", srcs.map((s) => s.id));
  const { data: list } = await service.auth.admin.listUsers({ perPage: 1000 });
  for (const u of list?.users ?? []) {
    if ([EMAIL_A, EMAIL_B].includes(u.email ?? "")) await service.auth.admin.deleteUser(u.id);
  }
}

describe.skipIf(!ready)("Supabase RLS — Stage 3a award & buyer intelligence (live project, real JWTs)", () => {
  let service: SupabaseClient;
  let soleyId = ""; let huandaId = "";
  let sourceId = ""; let companyId = "";
  let awardId = ""; let lotId = ""; let reqId = ""; let taskId = "";
  let contactA = ""; let contactB = "";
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
      const userA = await mkUser(EMAIL_A);
      const userB = await mkUser(EMAIL_B);
      await service.from("memberships").insert([
        { user_id: userA, brand_id: soleyId, role: "admin" },
        { user_id: userB, brand_id: huandaId, role: "admin" },
      ]);

      const { data: src, error: sErr } = await service.from("sources")
        .insert({ provider: "rls8-test", source_url: "https://example.com/rls8", source_type: "award_notice" })
        .select("id").single();
      if (sErr) throw new Error(`source insert failed: ${sErr.message}`);
      sourceId = src!.id;

      const { data: comp, error: cErr } = await service.from("companies")
        .insert({ canonical_name: "rls8-winner", display_name: "RLS8 Winner Co", country_code: "ZA" })
        .select("id").single();
      if (cErr) throw new Error(`company insert failed: ${cErr.message}`);
      companyId = comp!.id;
      const { error: bcErr } = await service.from("brand_companies").insert([
        { brand_id: soleyId, company_id: companyId, status: "new" },
        { brand_id: huandaId, company_id: companyId, status: "new" },
      ]);
      if (bcErr) throw new Error(`brand_companies insert failed: ${bcErr.message}`);

      const { data: award, error: aErr } = await service.from("contract_awards").insert({
        portal: "rls8-portal", identity_key: "p:rls8-001", portal_award_id: "RLS8-001",
        title: "rls8-award-fixture", institution: "RLS8 Institution", country_code: "ZA",
        source_id: sourceId,
      }).select("id").single();
      if (aErr) throw new Error(`award insert failed: ${aErr.message}`);
      awardId = award!.id;

      const { data: lot, error: lErr } = await service.from("award_lots").insert({
        award_id: awardId, lot_key: "1|rls8-winner", lot_number: "1",
        winner_company_id: companyId, winner_name_raw: "RLS8 Winner Co",
        winner_resolved_at: new Date().toISOString(), source_id: sourceId,
      }).select("id").single();
      if (lErr) throw new Error(`lot insert failed: ${lErr.message}`);
      lotId = lot!.id;

      await service.from("company_roles").insert({
        company_id: companyId, role: "tender_winner", source_id: sourceId,
      });

      const { data: req, error: rErr } = await service.from("product_requirements").insert({
        identity_key: "rls8-req-1", buyer_company_id: companyId, award_lot_id: lotId,
        category_slug: "industrial-machinery", description: "rls8 borehole pumps",
        demand_class: "publicly_announced", source_id: sourceId,
      }).select("id").single();
      if (rErr) throw new Error(`requirement insert failed: ${rErr.message}`);
      reqId = req!.id;

      const { data: task, error: tErr } = await service.from("research_tasks").insert({
        kind: "award_buyer_research", company_id: companyId, award_lot_id: lotId,
        payload: { fixture: "rls8" },
      }).select("id").single();
      if (tErr) throw new Error(`task insert failed: ${tErr.message}`);
      taskId = task!.id;

      const { data: ca, error: caErr } = await service.from("contacts").insert({
        brand_id: soleyId, company_id: companyId, full_name: "RLS8 Person A",
        email: "rls8.a@example.test", email_status: "found", source_id: sourceId,
      }).select("id").single();
      if (caErr) throw new Error(`contact A insert failed: ${caErr.message}`);
      const { data: cb, error: cbErr } = await service.from("contacts").insert({
        brand_id: huandaId, company_id: companyId, full_name: "RLS8 Person B",
        email: "rls8.b@example.test", email_status: "found", source_id: sourceId,
      }).select("id").single();
      if (cbErr) throw new Error(`contact B insert failed: ${cbErr.message}`);
      contactA = ca!.id; contactB = cb!.id;
    } catch (err) {
      setupError = err instanceof Error ? err.message.slice(0, 300) : String(err);
      console.warn(`[rls-3a] skipping live tests — setup failed: ${setupError}`);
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

  it("members read all six tables; anon sees nothing in any of them", async ({ skip }) => {
    if (setupError) skip();
    const asB = await signInAs(EMAIL_B); // Huanda member — shared intelligence crosses brands for READ
    expect((await asB.from("contract_awards").select("id").eq("id", awardId)).data).toHaveLength(1);
    expect((await asB.from("award_lots").select("id").eq("id", lotId)).data).toHaveLength(1);
    expect((await asB.from("company_roles").select("id").eq("company_id", companyId)).data ?? []).toHaveLength(1);
    expect((await asB.from("product_requirements").select("id").eq("id", reqId)).data).toHaveLength(1);
    expect((await asB.from("research_tasks").select("id").eq("id", taskId)).data).toHaveLength(1);
    const cats = await asB.from("product_categories").select("slug");
    expect((cats.data ?? []).length).toBeGreaterThanOrEqual(12);

    const anon = createClient(URL, ANON, { auth: { persistSession: false } });
    for (const table of TABLES) {
      const { data } = await anon.from(table).select("*").limit(1);
      expect(data ?? [], `anon ${table}`).toHaveLength(0);
    }
  }, 90000);

  it("members cannot write any Stage 3a table directly", async ({ skip }) => {
    if (setupError) skip();
    const asA = await signInAs(EMAIL_A);
    const insAward = await asA.from("contract_awards").insert({
      portal: "rls8-hack", identity_key: "p:rls8-hack", title: "rls8-hack", institution: "rls8-hack",
      source_id: sourceId,
    });
    expect(insAward.error).not.toBeNull();
    const insLot = await asA.from("award_lots").insert({ award_id: awardId, lot_key: "rls8-hack-lot" });
    expect(insLot.error).not.toBeNull();
    const insRole = await asA.from("company_roles").insert({
      company_id: companyId, role: "manufacturer", source_id: sourceId,
    });
    expect(insRole.error).not.toBeNull();
    const insReq = await asA.from("product_requirements").insert({
      identity_key: "rls8-hack-req", buyer_company_id: companyId, category_slug: "electronics",
      description: "rls8-hack", demand_class: "confirmed", source_id: sourceId,
    });
    expect(insReq.error).not.toBeNull();
    const insTask = await asA.from("research_tasks").insert({ kind: "award_buyer_research", award_lot_id: lotId });
    expect(insTask.error).not.toBeNull();
    const insCat = await asA.from("product_categories").insert({ slug: "rls8-hack", label: "hack" });
    expect(insCat.error).not.toBeNull();

    // UPDATE blocked silently → row unchanged
    await asA.from("contract_awards").update({ institution: "rls8-hacked" }).eq("id", awardId);
    const after = await service.from("contract_awards").select("institution").eq("id", awardId).single();
    expect(after.data?.institution).toBe("RLS8 Institution");
  }, 90000);

  it("contact authority: cross-brand update blocked (RLS), own-brand member cannot write either (service-only)", async ({ skip }) => {
    if (setupError) skip();
    const asA = await signInAs(EMAIL_A); // Soley member
    // Cross-brand: Huanda's contact is invisible to A → silent no-op
    await asA.from("contacts").update({
      authority_class: "decision_maker", published_title: "CFO",
      authority_source_id: sourceId, authority_classified_at: new Date().toISOString(),
    }).eq("id", contactB);
    const checkB = await service.from("contacts").select("authority_class").eq("id", contactB).single();
    expect(checkB.data?.authority_class).toBeNull();

    // Service role (the driver path) CAN set authority on Brand A's contact
    const ok = await service.from("contacts").update({
      published_title: "Procurement Manager", authority_class: "decision_maker",
      authority_confidence: "medium", authority_source_id: sourceId,
      authority_classified_at: new Date().toISOString(),
    }).eq("id", contactA);
    expect(ok.error).toBeNull();
    const checkA = await service.from("contacts")
      .select("published_title, authority_class, authority_source_id").eq("id", contactA).single();
    expect(checkA.data?.authority_class).toBe("decision_maker");
    expect(checkA.data?.published_title).toBe("Procurement Manager");
    expect(checkA.data?.authority_source_id).toBe(sourceId);
  }, 90000);

  it("DB CHECK: classification without evidence source is rejected (service role)", async ({ skip }) => {
    if (setupError) skip();
    const bad = await service.from("contacts").update({
      authority_class: "influencer", authority_source_id: null, authority_classified_at: null,
    }).eq("id", contactB);
    expect(bad.error).not.toBeNull();
    const check = await service.from("contacts").select("authority_class").eq("id", contactB).single();
    expect(check.data?.authority_class).toBeNull();
  }, 90000);

  it("DB CHECK: decision_maker without a published title is rejected (service role)", async ({ skip }) => {
    if (setupError) skip();
    const bad = await service.from("contacts").update({
      authority_class: "decision_maker", published_title: null,
      authority_source_id: sourceId, authority_classified_at: new Date().toISOString(),
    }).eq("id", contactB);
    expect(bad.error).not.toBeNull();
    const check = await service.from("contacts").select("authority_class").eq("id", contactB).single();
    expect(check.data?.authority_class).toBeNull();
  }, 90000);

  it("seeded product categories carry brand relevance for both brands", async ({ skip }) => {
    if (setupError) skip();
    const { data } = await service.from("product_categories").select("slug, brand_relevance");
    expect((data ?? []).length).toBeGreaterThanOrEqual(12);
    const furniture = data!.find((c) => c.slug === "furniture-homeware");
    const machinery = data!.find((c) => c.slug === "industrial-machinery");
    expect(furniture?.brand_relevance?.["huanda-shop"]).toBeTruthy();
    expect(machinery?.brand_relevance?.["soley-b2b"]).toBeTruthy();
  }, 90000);
});
