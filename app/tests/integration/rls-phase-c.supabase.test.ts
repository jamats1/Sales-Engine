/**
 * Phase C RLS verification against the REAL Supabase project — real JWTs.
 * Skipped unless RUN_SUPABASE_TESTS=1 and Supabase env vars are present.
 * If the live project is unreachable (e.g. local proxy off), tests skip with
 * the reason logged — skipped is never counted as passed.
 *
 * Verifies for all five Phase C tables (icp_segments, account_profiles,
 * signals, contacts, qualification_scores):
 *  - brand A user cannot read brand B rows (and vice versa)
 *  - cross-brand writes fail
 *  - anonymous access fails (returns nothing / is rejected)
 *  - sales role: read yes, write no
 *  - researcher role: research-data writes yes, ICP-admin writes no
 *  - composite FK blocks a signal referencing a company outside the brand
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

const EMAIL_A = "rls2-admin-a@salesengine.test";   // Soley admin
const EMAIL_B = "rls2-admin-b@salesengine.test";   // Huanda admin
const EMAIL_C = "rls2-sales-a@salesengine.test";   // Soley sales
const EMAIL_D = "rls2-research-a@salesengine.test"; // Soley researcher
const PASSWORD = "rls2-test-password-123!";

const PHASE_C_TABLES = ["icp_segments", "account_profiles", "signals", "contacts", "qualification_scores"] as const;

async function cleanup(service: SupabaseClient) {
  const { data: comps } = await service.from("companies").select("id").like("canonical_name", "rls2-%");
  const ids = (comps ?? []).map((c) => c.id);
  if (ids.length) {
    for (const t of ["qualification_scores", "contacts", "signals", "account_profiles"]) {
    // composite-FK tables first
      await service.from(t).delete().in("company_id", ids);
    }
    await service.from("brand_companies").delete().in("company_id", ids);
    await service.from("companies").delete().in("id", ids);
  }
  const { data: segs } = await service.from("icp_segments").select("id").like("name", "rls2-%");
  if (segs?.length) await service.from("icp_segments").delete().in("id", segs.map((s) => s.id));
  const { data: srcs } = await service.from("sources").select("id").eq("provider", "rls2-test");
  if (srcs?.length) {
    await service.from("company_evidence").delete().in("source_id", srcs.map((s) => s.id));
    await service.from("sources").delete().in("id", srcs.map((s) => s.id));
  }
  const { data: list } = await service.auth.admin.listUsers({ perPage: 1000 });
  for (const u of list?.users ?? []) {
    if ([EMAIL_A, EMAIL_B, EMAIL_C, EMAIL_D].includes(u.email ?? "")) {
      await service.auth.admin.deleteUser(u.id);
    }
  }
}

describe.skipIf(!ready)("Supabase RLS — Phase C tables (live project, real JWTs)", () => {
  let service: SupabaseClient;
  let soleyId = "";
  let huandaId = "";
  let userA = ""; let userB = ""; let userC = ""; let userD = "";
  let companyA = ""; let companyB = "";
  let sourceId = "";
  let setupError: string | null = null;

  beforeAll(async () => {
    try {
      service = createClient(URL, SERVICE, { auth: { persistSession: false } });
      await cleanup(service);

      const { data: brands, error: bErr } = await service.from("brands").select("id, slug");
      if (bErr) throw new Error(`brands read failed: ${bErr.message}`);
      soleyId = brands!.find((b) => b.slug === "soley-b2b")!.id;
      huandaId = brands!.find((b) => b.slug === "huanda-shop")!.id;

      const mkUser = async (email: string) => {
        const { data, error } = await service.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
        if (error) throw new Error(`createUser ${email} failed: ${error.message}`);
        return data.user!.id;
      };
      userA = await mkUser(EMAIL_A);
      userB = await mkUser(EMAIL_B);
      userC = await mkUser(EMAIL_C);
      userD = await mkUser(EMAIL_D);

      const { error: mErr } = await service.from("memberships").insert([
        { user_id: userA, brand_id: soleyId, role: "admin" },
        { user_id: userB, brand_id: huandaId, role: "admin" },
        { user_id: userC, brand_id: soleyId, role: "sales" },
        { user_id: userD, brand_id: soleyId, role: "researcher" },
      ]);
      if (mErr) throw new Error(`memberships failed: ${mErr.message}`);

      const mk = async (name: string, domain: string) => {
        const { data, error } = await service.from("companies")
          .insert({ canonical_name: name.toLowerCase(), display_name: name, normalized_domain: domain })
          .select("id").single();
        if (error) throw new Error(`company insert failed: ${error.message}`);
        return data!.id as string;
      };
      companyA = await mk("RLS2-Alpha", "rls2-alpha.test");
      companyB = await mk("RLS2-Beta", "rls2-beta.test");
      const { error: bcErr } = await service.from("brand_companies").insert([
        { brand_id: soleyId, company_id: companyA, status: "new" },
        { brand_id: huandaId, company_id: companyB, status: "new" },
      ]);
      if (bcErr) throw new Error(`brand_companies failed: ${bcErr.message}`);

      const { data: src, error: sErr } = await service.from("sources")
        .insert({ provider: "rls2-test", source_url: "https://example.com/rls2", source_type: "test" })
        .select("id").single();
      if (sErr) throw new Error(`source insert failed: ${sErr.message}`);
      sourceId = src!.id;

      // Fixture rows for BOTH brands in every Phase C table.
      const { error: segErr } = await service.from("icp_segments").insert([
        { brand_id: soleyId, name: "rls2-seg-soley", countries: ["KE"] },
        { brand_id: huandaId, name: "rls2-seg-huanda", countries: ["DE"] },
      ]);
      if (segErr) throw new Error(`icp_segments fixture failed: ${segErr.message}`);
      const { error: apErr } = await service.from("account_profiles").insert([
        { brand_id: soleyId, company_id: companyA, business_model: "rls2 model A" },
        { brand_id: huandaId, company_id: companyB, business_model: "rls2 model B" },
      ]);
      if (apErr) throw new Error(`account_profiles fixture failed: ${apErr.message}`);
      const { error: sigErr } = await service.from("signals").insert([
        { brand_id: soleyId, company_id: companyA, category: "government_tender", description: "rls2 sig A", source_id: sourceId },
        { brand_id: huandaId, company_id: companyB, category: "retail_expansion", description: "rls2 sig B", source_id: sourceId },
      ]);
      if (sigErr) throw new Error(`signals fixture failed: ${sigErr.message}`);
      const { error: ctErr } = await service.from("contacts").insert([
        { brand_id: soleyId, company_id: companyA, full_name: "RLS2 Person A", source_id: sourceId },
        { brand_id: huandaId, company_id: companyB, full_name: "RLS2 Person B", source_id: sourceId },
      ]);
      if (ctErr) throw new Error(`contacts fixture failed: ${ctErr.message}`);
      const { error: qsErr } = await service.from("qualification_scores").insert([
        { brand_id: soleyId, company_id: companyA, icp_fit: 70, model: "rls2-test", scoring_version: "test-1" },
        { brand_id: huandaId, company_id: companyB, icp_fit: 80, model: "rls2-test", scoring_version: "test-1" },
      ]);
      if (qsErr) throw new Error(`qualification_scores fixture failed: ${qsErr.message}`);
    } catch (err) {
      setupError = err instanceof Error ? err.message.slice(0, 300) : String(err);
      console.warn(`[rls-phase-c] skipping live tests — setup failed: ${setupError}`);
    }
  }, 120000);

  afterAll(async () => {
    if (!service) return;
    try {
      await cleanup(service);
    } catch { /* best-effort when unreachable */ }
  }, 90000);

  async function signInAs(email: string): Promise<SupabaseClient> {
    const client = createClient(URL, ANON, { auth: { persistSession: false } });
    const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
    if (error) throw new Error(`sign-in ${email} failed: ${error.message}`);
    return client;
  }

  it("brand A admin sees only brand A rows in every Phase C table", async ({ skip }) => {
    if (setupError) skip();
    const asA = await signInAs(EMAIL_A);
    for (const t of PHASE_C_TABLES) {
      const { data, error } = await asA.from(t).select("brand_id");
      expect(error, `${t} read`).toBeNull();
      const brandIds = new Set((data ?? []).map((r) => (r as { brand_id: string }).brand_id));
      expect(brandIds.has(huandaId), `${t} must not leak Huanda rows`).toBe(false);
      expect(brandIds.has(soleyId), `${t} should contain Soley fixture`).toBe(true);
    }
  }, 90000);

  it("brand B admin sees only brand B rows in every Phase C table", async ({ skip }) => {
    if (setupError) skip();
    const asB = await signInAs(EMAIL_B);
    for (const t of PHASE_C_TABLES) {
      const { data, error } = await asB.from(t).select("brand_id");
      expect(error, `${t} read`).toBeNull();
      const brandIds = new Set((data ?? []).map((r) => (r as { brand_id: string }).brand_id));
      expect(brandIds.has(soleyId), `${t} must not leak Soley rows`).toBe(false);
      expect(brandIds.has(huandaId), `${t} should contain Huanda fixture`).toBe(true);
    }
  }, 90000);

  it("anonymous access returns nothing from every Phase C table", async ({ skip }) => {
    if (setupError) skip();
    const anon = createClient(URL, ANON, { auth: { persistSession: false } });
    for (const t of PHASE_C_TABLES) {
      const { data } = await anon.from(t).select("brand_id");
      expect(data ?? [], `anon ${t}`).toHaveLength(0);
    }
  }, 60000);

  it("cross-brand writes fail (icp_segments + contacts)", async ({ skip }) => {
    if (setupError) skip();
    const asA = await signInAs(EMAIL_A);
    const seg = await asA.from("icp_segments").insert({ brand_id: huandaId, name: "rls2-cross-seg" });
    expect(seg.error, "cross-brand segment insert must fail").not.toBeNull();
    const ct = await asA.from("contacts").insert({
      brand_id: huandaId, company_id: companyB, full_name: "RLS2 Cross", source_id: sourceId,
    });
    expect(ct.error, "cross-brand contact insert must fail").not.toBeNull();
  }, 60000);

  it("sales role reads but cannot write; researcher writes research data but not ICP segments", async ({ skip }) => {
    if (setupError) skip();
    const asSales = await signInAs(EMAIL_C);
    const { data: salesReads } = await asSales.from("contacts").select("id").eq("brand_id", soleyId);
    expect((salesReads ?? []).length, "sales can read own-brand contacts").toBeGreaterThan(0);
    const salesWrite = await asSales.from("contacts").insert({
      brand_id: soleyId, company_id: companyA, full_name: "RLS2 Sales Write", source_id: sourceId,
    });
    expect(salesWrite.error, "sales must not insert contacts").not.toBeNull();

    const asResearcher = await signInAs(EMAIL_D);
    const sig = await asResearcher.from("signals").insert({
      brand_id: soleyId, company_id: companyA, category: "product_launch",
      description: "rls2 researcher signal", source_id: sourceId,
    });
    expect(sig.error, "researcher can insert signals").toBeNull();
    const seg = await asResearcher.from("icp_segments").insert({ brand_id: soleyId, name: "rls2-researcher-seg" });
    expect(seg.error, "researcher must not manage ICP segments").not.toBeNull();
  }, 90000);

  it("composite FK blocks a signal tying a brand to another brand's company (service role)", async ({ skip }) => {
    if (setupError) skip();
    const res = await service.from("signals").insert({
      brand_id: soleyId, company_id: companyB, category: "product_launch",
      description: "rls2 cross-brand FK probe", source_id: sourceId,
    });
    expect(res.error, "composite FK must reject mismatched brand/company").not.toBeNull();
  }, 60000);
});
