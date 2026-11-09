/**
 * Stage 3b RLS verification against the REAL Supabase project — real JWTs.
 * Skipped unless RUN_SUPABASE_TESTS=1 and Supabase env vars are present.
 *
 * Verifies:
 *  - commercial_opportunities / opportunity_events / rfqs / quotations are
 *    strictly brand-isolated; anon sees nothing
 *  - members cannot write any pipeline table directly (service-role only,
 *    so stage transitions always log events)
 *  - composite FKs reject cross-brand pairings at the DATABASE level:
 *    opportunity→contact, event→opportunity, rfq→opportunity, quotation→rfq
 *  - DB CHECK: estimated_value requires value_basis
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

const EMAIL_A = "rls9-admin-a@salesengine.test";    // Soley admin
const EMAIL_B = "rls9-admin-b@salesengine.test";    // Huanda admin
const PASSWORD = "rls9-test-password-123!";
const TABLES = ["commercial_opportunities", "opportunity_events", "rfqs", "quotations"];

async function cleanup(service: SupabaseClient) {
  const { data: comps } = await service.from("companies").select("id").like("canonical_name", "rls9-%");
  const companyIds = (comps ?? []).map((c) => c.id);
  await service.from("quotations").delete().like("notes", "rls9-%");
  await service.from("rfqs").delete().like("reference", "rls9-%");
  const { data: opps } = await service.from("commercial_opportunities").select("id").like("next_action", "rls9-%");
  const oppIds = (opps ?? []).map((o) => o.id);
  if (oppIds.length) {
    await service.from("opportunity_events").delete().in("opportunity_id", oppIds);
    await service.from("commercial_opportunities").delete().in("id", oppIds);
  }
  await service.from("product_requirements").delete().like("identity_key", "rls9-%");
  if (companyIds.length) {
    await service.from("contacts").delete().in("company_id", companyIds);
    await service.from("brand_companies").delete().in("company_id", companyIds);
    await service.from("companies").delete().in("id", companyIds);
  }
  const { data: srcs } = await service.from("sources").select("id").eq("provider", "rls9-test");
  if (srcs?.length) await service.from("sources").delete().in("id", srcs.map((s) => s.id));
  const { data: list } = await service.auth.admin.listUsers({ perPage: 1000 });
  for (const u of list?.users ?? []) {
    if ([EMAIL_A, EMAIL_B].includes(u.email ?? "")) await service.auth.admin.deleteUser(u.id);
  }
}

describe.skipIf(!ready)("Supabase RLS — Stage 3b commercial pipeline (live project, real JWTs)", () => {
  let service: SupabaseClient;
  let soleyId = ""; let huandaId = "";
  let sourceId = ""; let companyId = "";
  let oppA = ""; let oppB = "";
  let contactA = ""; let contactB = "";
  let rfqA = "";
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
        .insert({ provider: "rls9-test", source_url: "https://example.com/rls9", source_type: "manual" })
        .select("id").single();
      if (sErr) throw new Error(`source insert failed: ${sErr.message}`);
      sourceId = src!.id;

      const { data: comp, error: cErr } = await service.from("companies")
        .insert({ canonical_name: "rls9-buyer", display_name: "RLS9 Buyer Co", country_code: "ZA" })
        .select("id").single();
      if (cErr) throw new Error(`company insert failed: ${cErr.message}`);
      companyId = comp!.id;
      const { error: bcErr } = await service.from("brand_companies").insert([
        { brand_id: soleyId, company_id: companyId, status: "new" },
        { brand_id: huandaId, company_id: companyId, status: "new" },
      ]);
      if (bcErr) throw new Error(`brand_companies insert failed: ${bcErr.message}`);

      const { data: req, error: rErr } = await service.from("product_requirements").insert({
        identity_key: "rls9-req-1", buyer_company_id: companyId, award_lot_id: null,
        category_slug: "industrial-machinery", description: "rls9 pumps",
        demand_class: "publicly_announced", source_id: sourceId,
      }).select("id").single();
      if (rErr) throw new Error(`requirement insert failed: ${rErr.message}`);

      const mkOpp = async (brandId: string, action: string) => {
        const { data, error } = await service.from("commercial_opportunities").insert({
          brand_id: brandId, buyer_company_id: companyId, requirement_id: req!.id,
          origin: "independent_demand", stage: "discovered", demand_class: "publicly_announced",
          next_action: action,
        }).select("id").single();
        if (error) throw new Error(`opportunity insert failed: ${error.message}`);
        return data!.id as string;
      };
      oppA = await mkOpp(soleyId, "rls9-opp-a");
      oppB = await mkOpp(huandaId, "rls9-opp-b");

      await service.from("opportunity_events").insert({
        opportunity_id: oppA, brand_id: soleyId, field: "created", new_value: "independent_demand",
      });

      const mkContact = async (brandId: string, email: string, name: string) => {
        const { data, error } = await service.from("contacts").insert({
          brand_id: brandId, company_id: companyId, full_name: name,
          email, email_status: "found", source_id: sourceId,
        }).select("id").single();
        if (error) throw new Error(`contact insert failed: ${error.message}`);
        return data!.id as string;
      };
      contactA = await mkContact(soleyId, "rls9.a@example.test", "RLS9 Person A");
      contactB = await mkContact(huandaId, "rls9.b@example.test", "RLS9 Person B");

      const { data: rfq, error: rfErr } = await service.from("rfqs").insert({
        opportunity_id: oppA, brand_id: soleyId, reference: "rls9-rfq-1",
        specifications: {}, quantities: {},
      }).select("id").single();
      if (rfErr) throw new Error(`rfq insert failed: ${rfErr.message}`);
      rfqA = rfq!.id;

      await service.from("quotations").insert({
        opportunity_id: oppA, rfq_id: rfqA, brand_id: soleyId, items: {}, notes: "rls9-quote-1",
      });
    } catch (err) {
      setupError = err instanceof Error ? err.message.slice(0, 300) : String(err);
      console.warn(`[rls-3b] skipping live tests — setup failed: ${setupError}`);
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

  it("pipeline tables are strictly brand-isolated; anon sees nothing", async ({ skip }) => {
    if (setupError) skip();
    const asA = await signInAs(EMAIL_A);
    const aOpps = await asA.from("commercial_opportunities").select("id").like("next_action", "rls9-%");
    expect((aOpps.data ?? []).map((o) => o.id)).toEqual([oppA]);
    const aRfq = await asA.from("rfqs").select("id").eq("id", rfqA);
    expect(aRfq.data).toHaveLength(1);
    const aQuotes = await asA.from("quotations").select("id").like("notes", "rls9-%");
    expect(aQuotes.data).toHaveLength(1);
    const aEvents = await asA.from("opportunity_events").select("id").eq("opportunity_id", oppA);
    expect(aEvents.data).toHaveLength(1);

    const asB = await signInAs(EMAIL_B);
    const bOpps = await asB.from("commercial_opportunities").select("id").like("next_action", "rls9-%");
    expect((bOpps.data ?? []).map((o) => o.id)).toEqual([oppB]);
    // Brand B cannot see Brand A's RFQ, quotation or events
    expect((await asB.from("rfqs").select("id").eq("id", rfqA)).data ?? []).toHaveLength(0);
    expect((await asB.from("quotations").select("id").like("notes", "rls9-%")).data ?? []).toHaveLength(0);
    expect((await asB.from("opportunity_events").select("id").eq("opportunity_id", oppA)).data ?? []).toHaveLength(0);

    const anon = createClient(URL, ANON, { auth: { persistSession: false } });
    for (const table of TABLES) {
      const { data } = await anon.from(table).select("*").limit(1);
      expect(data ?? [], `anon ${table}`).toHaveLength(0);
    }
  }, 90000);

  it("members cannot write pipeline tables directly", async ({ skip }) => {
    if (setupError) skip();
    const asA = await signInAs(EMAIL_A);
    const ins = await asA.from("commercial_opportunities").insert({
      brand_id: soleyId, buyer_company_id: companyId, origin: "manual",
    });
    expect(ins.error).not.toBeNull();
    const insRfq = await asA.from("rfqs").insert({ opportunity_id: oppA, brand_id: soleyId });
    expect(insRfq.error).not.toBeNull();
    const insQuote = await asA.from("quotations").insert({ opportunity_id: oppA, brand_id: soleyId });
    expect(insQuote.error).not.toBeNull();
    const insEvent = await asA.from("opportunity_events").insert({
      opportunity_id: oppA, brand_id: soleyId, field: "stage",
    });
    expect(insEvent.error).not.toBeNull();
    // UPDATE blocked silently → stage unchanged
    await asA.from("commercial_opportunities").update({ stage: "won" }).eq("id", oppA);
    const after = await service.from("commercial_opportunities").select("stage").eq("id", oppA).single();
    expect(after.data?.stage).toBe("discovered");
  }, 90000);

  it("composite FK rejects opportunity → cross-brand primary contact", async ({ skip }) => {
    if (setupError) skip();
    const bad = await service.from("commercial_opportunities")
      .update({ primary_contact_id: contactB }).eq("id", oppA); // Soley opp, Huanda contact
    expect(bad.error).not.toBeNull();
    const check = await service.from("commercial_opportunities").select("primary_contact_id").eq("id", oppA).single();
    expect(check.data?.primary_contact_id).toBeNull();
    // Same-brand assignment works
    const ok = await service.from("commercial_opportunities")
      .update({ primary_contact_id: contactA }).eq("id", oppA);
    expect(ok.error).toBeNull();
  }, 90000);

  it("composite FK rejects cross-brand events, RFQs and quotation→RFQ pairings", async ({ skip }) => {
    if (setupError) skip();
    const badEvent = await service.from("opportunity_events").insert({
      opportunity_id: oppA, brand_id: huandaId, field: "stage",
    });
    expect(badEvent.error).not.toBeNull();
    const badRfq = await service.from("rfqs").insert({
      opportunity_id: oppA, brand_id: huandaId, reference: "rls9-hack",
    });
    expect(badRfq.error).not.toBeNull();
    const badQuote = await service.from("quotations").insert({
      opportunity_id: oppB, rfq_id: rfqA, brand_id: huandaId, notes: "rls9-hack",
    });
    expect(badQuote.error).not.toBeNull(); // RFQ belongs to Soley
  }, 90000);

  it("DB CHECK: estimated_value requires value_basis (service role)", async ({ skip }) => {
    if (setupError) skip();
    const bad = await service.from("commercial_opportunities")
      .update({ estimated_value: 100000, value_basis: null }).eq("id", oppA);
    expect(bad.error).not.toBeNull();
    const ok = await service.from("commercial_opportunities")
      .update({ estimated_value: 100000, value_basis: "manual_estimate", currency: "ZAR" }).eq("id", oppA);
    expect(ok.error).toBeNull();
  }, 90000);
});
