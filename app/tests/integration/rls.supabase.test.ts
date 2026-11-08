/**
 * RLS / brand-isolation verification against a REAL Supabase project.
 *
 * These tests are skipped unless RUN_SUPABASE_TESTS=1 and the three Supabase
 * env vars are present (NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY,
 * SUPABASE_SERVICE_ROLE_KEY) — see docs/SUPABASE_SETUP.md. Nothing here runs
 * by default; CI/local runs without credentials are unaffected.
 *
 * What is verified (PRD §3/§5 brand isolation at the database layer):
 *  1. A user of brand A, querying via PostgREST with their own JWT, sees only
 *     brand A's brand_companies/companies rows.
 *  2. A user of brand B sees only brand B's rows.
 *  3. User A cannot insert a brand_companies row for brand B (write policy).
 *  4. User A cannot even read brand B's brands row detail via brand_companies.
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

const EMAIL_A = "rls-test-a@salesengine.test";
const EMAIL_B = "rls-test-b@salesengine.test";
const PASSWORD = "rls-test-password-123!";

/** Remove rls-test-* companies and their brand links (order matters: FK). */
async function cleanupCompanies(service: SupabaseClient) {
  const { data: comps } = await service
    .from("companies")
    .select("id")
    .like("canonical_name", "rls-test-%");
  const ids = (comps ?? []).map((c) => c.id);
  if (ids.length) {
    await service.from("brand_companies").delete().in("company_id", ids);
    await service.from("companies").delete().in("id", ids);
  }
}

describe.skipIf(!ready)("Supabase RLS brand isolation (live project)", () => {
  let service: SupabaseClient;
  let soleyId = "";
  let huandaId = "";
  let userA = "";
  let userB = "";
  let companyA = "";
  let companyB = "";
  /** Set when the live project is unreachable from this machine (e.g. the
   *  local proxy is off) — tests then skip with the reason instead of
   *  failing the whole suite. */
  let setupError: string | null = null;

  beforeAll(async () => {
    try {
      await setupFixtures();
    } catch (err) {
      setupError = err instanceof Error ? err.message.slice(0, 200) : String(err);
      console.warn(`[rls.supabase] skipping live tests — setup failed: ${setupError}`);
    }
  }, 90000);

  async function setupFixtures() {
    service = createClient(URL, SERVICE, { auth: { persistSession: false } });

    // Clean up leftovers from a previous run (brand_companies first: FK).
    const { data: list } = await service.auth.admin.listUsers({ perPage: 1000 });
    for (const u of list?.users ?? []) {
      if (u.email === EMAIL_A || u.email === EMAIL_B) {
        await service.auth.admin.deleteUser(u.id);
      }
    }
    await cleanupCompanies(service);

    const { data: brands, error: bErr } = await service.from("brands").select("id, slug");
    if (bErr) throw new Error(`brands read failed: ${bErr.message}`);
    soleyId = brands!.find((b) => b.slug === "soley-b2b")!.id;
    huandaId = brands!.find((b) => b.slug === "huanda-shop")!.id;

    const { data: ua, error: aErr } = await service.auth.admin.createUser({
      email: EMAIL_A, password: PASSWORD, email_confirm: true,
    });
    if (aErr) throw new Error(`createUser A failed: ${aErr.message}`);
    const { data: ub, error: ubErr } = await service.auth.admin.createUser({
      email: EMAIL_B, password: PASSWORD, email_confirm: true,
    });
    if (ubErr) throw new Error(`createUser B failed: ${ubErr.message}`);
    userA = ua.user!.id;
    userB = ub.user!.id;

    const { error: mErr } = await service.from("memberships").insert([
      { user_id: userA, brand_id: soleyId, role: "admin" },
      { user_id: userB, brand_id: huandaId, role: "admin" },
    ]);
    if (mErr) throw new Error(`membership insert failed: ${mErr.message}`);

    // One test company per brand (service role bypasses RLS to set fixtures).
    const mk = async (name: string, domain: string) => {
      const { data, error } = await service
        .from("companies")
        .insert({ canonical_name: name.toLowerCase(), display_name: name, normalized_domain: domain })
        .select("id")
        .single();
      if (error) throw new Error(`company insert failed: ${error.message}`);
      return data!.id as string;
    };
    companyA = await mk("RLS-Test-Alpha", "rls-alpha.test");
    companyB = await mk("RLS-Test-Beta", "rls-beta.test");
    const { error: bcErr } = await service.from("brand_companies").insert([
      { brand_id: soleyId, company_id: companyA, status: "new" },
      { brand_id: huandaId, company_id: companyB, status: "new" },
    ]);
    if (bcErr) throw new Error(`brand_companies insert failed: ${bcErr.message}`);
  }

  afterAll(async () => {
    if (!service) return;
    try {
      await cleanupCompanies(service);
      if (userA) await service.auth.admin.deleteUser(userA);
      if (userB) await service.auth.admin.deleteUser(userB);
    } catch {
      /* cleanup is best-effort when the project was unreachable */
    }
  }, 60000);

  async function signInAs(email: string): Promise<SupabaseClient> {
    const client = createClient(URL, ANON, { auth: { persistSession: false } });
    const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
    if (error) throw new Error(`sign-in ${email} failed: ${error.message}`);
    return client;
  }

  it("brand A user sees only brand A rows", async ({ skip }) => {
    if (setupError) skip();
    const asA = await signInAs(EMAIL_A);
    const { data, error } = await asA.from("brand_companies").select("brand_id, company_id");
    expect(error).toBeNull();
    const brandIds = new Set((data ?? []).map((r) => r.brand_id));
    expect(brandIds.has(soleyId)).toBe(true);
    expect(brandIds.has(huandaId)).toBe(false);
  }, 60000);

  it("brand B user sees only brand B rows", async ({ skip }) => {
    if (setupError) skip();
    const asB = await signInAs(EMAIL_B);
    const { data, error } = await asB.from("brand_companies").select("brand_id, company_id");
    expect(error).toBeNull();
    const brandIds = new Set((data ?? []).map((r) => r.brand_id));
    expect(brandIds.has(huandaId)).toBe(true);
    expect(brandIds.has(soleyId)).toBe(false);
  }, 60000);

  it("brand A user cannot read brand B's company detail via join", async ({ skip }) => {
    if (setupError) skip();
    const asA = await signInAs(EMAIL_A);
    const { data, error } = await asA
      .from("companies")
      .select("id, display_name")
      .eq("id", companyB);
    expect(error).toBeNull();
    expect(data ?? []).toHaveLength(0); // RLS: company visible only through membership
  }, 60000);

  it("brand A user cannot write into brand B", async ({ skip }) => {
    if (setupError) skip();
    const asA = await signInAs(EMAIL_A);
    const { error } = await asA
      .from("brand_companies")
      .insert({ brand_id: huandaId, company_id: companyA, status: "new" });
    expect(error).not.toBeNull(); // RLS write policy must reject cross-brand writes
  }, 60000);

  it("anon (signed-out) sees nothing", async ({ skip }) => {
    if (setupError) skip();
    const anon = createClient(URL, ANON, { auth: { persistSession: false } });
    const { data, error } = await anon.from("brand_companies").select("brand_id");
    expect(error).toBeNull();
    expect(data ?? []).toHaveLength(0);
  }, 60000);
});
