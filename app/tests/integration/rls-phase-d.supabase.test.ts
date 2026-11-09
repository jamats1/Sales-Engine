/**
 * Phase D RLS verification against the REAL Supabase project — real JWTs.
 * Skipped unless RUN_SUPABASE_TESTS=1 and Supabase env vars are present.
 *
 * Verifies for the Phase D provider-engine tables:
 *  - provider_settings / budget_settings: any brand member reads, only
 *    platform admins (admin in any brand) write, anon sees nothing
 *  - provider_attempts: strict brand isolation, editor-only writes,
 *    append-only (no update policy)
 *  - contacts email integrity: 'generated'/'accept_all' accepted, per-brand
 *    email uniqueness enforced at the database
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

const EMAIL_A = "rls3-admin-a@salesengine.test";    // Soley admin
const EMAIL_B = "rls3-admin-b@salesengine.test";    // Huanda admin
const EMAIL_C = "rls3-sales-a@salesengine.test";    // Soley sales
const PASSWORD = "rls3-test-password-123!";

async function cleanup(service: SupabaseClient) {
  await service.from("provider_attempts").delete().like("provider", "rls3-%");
  const { data: comps } = await service.from("companies").select("id").like("canonical_name", "rls3-%");
  const ids = (comps ?? []).map((c) => c.id);
  if (ids.length) {
    await service.from("contacts").delete().in("company_id", ids);
    await service.from("brand_companies").delete().in("company_id", ids);
    await service.from("companies").delete().in("id", ids);
  }
  const { data: srcs } = await service.from("sources").select("id").eq("provider", "rls3-test");
  if (srcs?.length) await service.from("sources").delete().in("id", srcs.map((s) => s.id));
  const { data: list } = await service.auth.admin.listUsers({ perPage: 1000 });
  for (const u of list?.users ?? []) {
    if ([EMAIL_A, EMAIL_B, EMAIL_C].includes(u.email ?? "")) {
      await service.auth.admin.deleteUser(u.id);
    }
  }
}

describe.skipIf(!ready)("Supabase RLS — Phase D provider engine (live project, real JWTs)", () => {
  let service: SupabaseClient;
  let soleyId = "";
  let huandaId = "";
  let userA = ""; let userB = ""; let userC = "";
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
      const { error: mErr } = await service.from("memberships").insert([
        { user_id: userA, brand_id: soleyId, role: "admin" },
        { user_id: userB, brand_id: huandaId, role: "admin" },
        { user_id: userC, brand_id: soleyId, role: "sales" },
      ]);
      if (mErr) throw new Error(`memberships failed: ${mErr.message}`);

      const mk = async (name: string, domain: string) => {
        const { data, error } = await service.from("companies")
          .insert({ canonical_name: name.toLowerCase(), display_name: name, normalized_domain: domain })
          .select("id").single();
        if (error) throw new Error(`company insert failed: ${error.message}`);
        return data!.id as string;
      };
      companyA = await mk("RLS3-Alpha", "rls3-alpha.test");
      companyB = await mk("RLS3-Beta", "rls3-beta.test");
      await service.from("brand_companies").insert([
        { brand_id: soleyId, company_id: companyA, status: "new" },
        { brand_id: huandaId, company_id: companyB, status: "new" },
      ]);

      const { data: src, error: sErr } = await service.from("sources")
        .insert({ provider: "rls3-test", source_url: "https://example.com/rls3", source_type: "test" })
        .select("id").single();
      if (sErr) throw new Error(`source insert failed: ${sErr.message}`);
      sourceId = src!.id;

      // Attempt fixtures for both brands.
      const { error: aErr } = await service.from("provider_attempts").insert([
        { brand_id: soleyId, provider: "rls3-prov", operation: "contact_discovery", status: "success" },
        { brand_id: huandaId, provider: "rls3-prov", operation: "contact_discovery", status: "failed", error: "rls3 fixture" },
      ]);
      if (aErr) throw new Error(`provider_attempts fixture failed: ${aErr.message}`);
    } catch (err) {
      setupError = err instanceof Error ? err.message.slice(0, 300) : String(err);
      console.warn(`[rls-phase-d] skipping live tests — setup failed: ${setupError}`);
    }
  }, 120000);

  afterAll(async () => {
    if (!service) return;
    try { await cleanup(service); } catch { /* best-effort when unreachable */ }
  }, 90000);

  async function signInAs(email: string): Promise<SupabaseClient> {
    const client = createClient(URL, ANON, { auth: { persistSession: false } });
    const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
    if (error) throw new Error(`sign-in ${email} failed: ${error.message}`);
    return client;
  }

  it("provider_settings: members read, platform admins write, sales cannot write", async ({ skip }) => {
    if (setupError) skip();
    const asSales = await signInAs(EMAIL_C);
    const read = await asSales.from("provider_settings").select("provider");
    expect(read.error).toBeNull();
    expect((read.data ?? []).length, "member can read provider settings").toBeGreaterThan(0);
    const write = await asSales.from("provider_settings").update({ enabled: false }).eq("provider", "team_page");
    // RLS blocks the write — either an error or zero rows changed; re-read to confirm.
    const after = await service.from("provider_settings").select("enabled").eq("provider", "team_page").single();
    expect(after.data!.enabled, "sales write must not change settings").toBe(true);
    void write;

    const asAdmin = await signInAs(EMAIL_A); // Soley admin = platform admin
    const upd = await asAdmin.from("provider_settings").update({ notes: "rls3 admin write probe" }).eq("provider", "team_page");
    expect(upd.error, "platform admin can update provider settings").toBeNull();
    await service.from("provider_settings").update({ notes: "Polite fetch of public pages; robots.txt honored." }).eq("provider", "team_page");
  }, 90000);

  it("budget_settings: singleton exists, members read, sales cannot write, admin can", async ({ skip }) => {
    if (setupError) skip();
    const asSales = await signInAs(EMAIL_C);
    const read = await asSales.from("budget_settings").select("*");
    expect(read.error).toBeNull();
    expect(read.data, "budget singleton readable").toHaveLength(1);
    expect(read.data![0]).toMatchObject({ free_only: true, monthly_budget_cents: 0 });

    await asSales.from("budget_settings").update({ monthly_budget_cents: 999999 }).eq("id", true);
    const afterSales = await service.from("budget_settings").select("monthly_budget_cents").eq("id", true).single();
    expect(afterSales.data!.monthly_budget_cents, "sales write blocked").toBe(0);

    const asAdmin = await signInAs(EMAIL_A);
    const upd = await asAdmin.from("budget_settings").update({ monthly_budget_cents: 500 }).eq("id", true);
    expect(upd.error, "admin can update budget").toBeNull();
    await service.from("budget_settings").update({ monthly_budget_cents: 0 }).eq("id", true); // restore
  }, 90000);

  it("provider_attempts: brand isolation + anon sees nothing", async ({ skip }) => {
    if (setupError) skip();
    const asA = await signInAs(EMAIL_A);
    const { data } = await asA.from("provider_attempts").select("brand_id");
    const ids = new Set((data ?? []).map((r) => (r as { brand_id: string }).brand_id));
    expect(ids.has(huandaId), "must not leak Huanda attempts").toBe(false);

    const anon = createClient(URL, ANON, { auth: { persistSession: false } });
    const { data: anonData } = await anon.from("provider_attempts").select("id");
    expect(anonData ?? [], "anon attempts").toHaveLength(0);
    const { data: anonSettings } = await anon.from("provider_settings").select("provider");
    expect(anonSettings ?? [], "anon settings").toHaveLength(0);
  }, 90000);

  it("provider_attempts: sales cannot insert; attempts are append-only", async ({ skip }) => {
    if (setupError) skip();
    const asSales = await signInAs(EMAIL_C);
    const ins = await asSales.from("provider_attempts").insert({
      brand_id: soleyId, provider: "rls3-prov", operation: "contact_discovery", status: "success",
    });
    expect(ins.error, "sales must not insert attempts").not.toBeNull();

    const asAdmin = await signInAs(EMAIL_A);
    const upd = await asAdmin.from("provider_attempts").update({ status: "failed" }).eq("provider", "rls3-prov");
    // No update policy: the update must not succeed.
    const stillThere = await service.from("provider_attempts").select("status").eq("provider", "rls3-prov").eq("brand_id", soleyId);
    expect((stillThere.data ?? []).every((r) => r.status === "success"), "attempts are append-only").toBe(true);
    void upd;
  }, 90000);

  it("contacts: generated/accept_all statuses valid; per-brand email uniqueness enforced", async ({ skip }) => {
    if (setupError) skip();
    const ins1 = await service.from("contacts").insert({
      brand_id: soleyId, company_id: companyA, full_name: "RLS3 Pattern Person",
      email: "rls3.person@rls3-alpha.test", email_status: "generated", source_id: sourceId,
    });
    expect(ins1.error, "generated status accepted").toBeNull();
    const ins2 = await service.from("contacts").insert({
      brand_id: soleyId, company_id: companyA, full_name: "RLS3 Other Person",
      email: "RLS3.Person@rls3-alpha.test", email_status: "accept_all", source_id: sourceId,
    });
    expect(ins2.error, "duplicate email per brand rejected (case-insensitive)").not.toBeNull();
    // Same email under the OTHER brand is allowed (brand-scoped dedupe).
    const ins3 = await service.from("contacts").insert({
      brand_id: huandaId, company_id: companyB, full_name: "RLS3 Person B",
      email: "rls3.person@rls3-alpha.test", email_status: "found", source_id: sourceId,
    });
    expect(ins3.error, "same email in another brand is allowed").toBeNull();
  }, 90000);
});
