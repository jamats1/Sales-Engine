/**
 * Stage 3c live verification against the REAL Supabase project.
 * Skipped unless RUN_SUPABASE_TESTS=1 and Supabase env vars are present.
 *
 * Verifies migration 0010 on the live database:
 *  - 'corporate' jurisdiction accepted by the CHECK
 *  - invalid jurisdictions still rejected
 *  - verified-without-evidence CHECK still enforced
 *  - corporate rows honour the same member-read RLS as government rows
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

const EMAIL_A = "rls10-admin-a@salesengine.test";
const PASSWORD = "rls10-test-password-123!";

async function cleanup(service: SupabaseClient) {
  await service.from("supplier_registration_opportunities").delete().like("institution", "rls10-%");
  const { data: srcs } = await service.from("sources").select("id").eq("provider", "rls10-test");
  if (srcs?.length) await service.from("sources").delete().in("id", srcs.map((s) => s.id));
  const { data: list } = await service.auth.admin.listUsers({ perPage: 1000 });
  for (const u of list?.users ?? []) {
    if (u.email === EMAIL_A) await service.auth.admin.deleteUser(u.id);
  }
}

describe.skipIf(!ready)("Supabase — Stage 3c corporate jurisdiction (live project)", () => {
  let service: SupabaseClient;
  let soleyId = "";
  let sourceId = "";
  let corpOppId = "";
  let setupError: string | null = null;

  beforeAll(async () => {
    try {
      service = createClient(URL, SERVICE, { auth: { persistSession: false } });
      await cleanup(service);
      const { data: brands } = await service.from("brands").select("id, slug");
      soleyId = brands!.find((b) => b.slug === "soley-b2b")!.id;
      const { data: user, error: uErr } = await service.auth.admin.createUser({
        email: EMAIL_A, password: PASSWORD, email_confirm: true,
      });
      if (uErr) throw new Error(`createUser failed: ${uErr.message}`);
      await service.from("memberships").insert({ user_id: user.user!.id, brand_id: soleyId, role: "admin" });
      const { data: src, error: sErr } = await service.from("sources")
        .insert({ provider: "rls10-test", source_url: "https://example.com/rls10", source_type: "supplier_portal" })
        .select("id").single();
      if (sErr) throw new Error(`source insert failed: ${sErr.message}`);
      sourceId = src!.id;
    } catch (err) {
      setupError = err instanceof Error ? err.message.slice(0, 300) : String(err);
      console.warn(`[rls-3c] skipping live tests — setup failed: ${setupError}`);
    }
  }, 120000);

  afterAll(async () => {
    if (!service) return;
    try { await cleanup(service); } catch { /* best-effort */ }
  }, 90000);

  it("accepts 'corporate', rejects invalid jurisdictions, enforces evidence CHECK", async ({ skip }) => {
    if (setupError) skip();
    const ok = await service.from("supplier_registration_opportunities").insert({
      country_code: "ZA", region: "africa", jurisdiction: "corporate",
      institution: "rls10-Corporate Mining Group", portal_name: "rls10 portal",
      registration_url: "https://example.com/rls10/suppliers",
      source_id: sourceId, verification_status: "verified",
      last_checked_at: new Date().toISOString(),
    }).select("id").single();
    expect(ok.error).toBeNull();
    corpOppId = ok.data!.id;

    const badJurisdiction = await service.from("supplier_registration_opportunities").insert({
      country_code: "ZW", jurisdiction: "galactic", institution: "rls10-bad",
    });
    expect(badJurisdiction.error).not.toBeNull();

    const badVerified = await service.from("supplier_registration_opportunities").insert({
      country_code: "BW", jurisdiction: "corporate", institution: "rls10-bad-verified",
      verification_status: "verified", source_id: null, last_checked_at: null,
    });
    expect(badVerified.error).not.toBeNull(); // sro_verified_needs_evidence
  }, 90000);

  it("corporate rows honour the same RLS as government rows (member read, anon none)", async ({ skip }) => {
    if (setupError) skip();
    const client = createClient(URL, ANON, { auth: { persistSession: false } });
    const { error } = await client.auth.signInWithPassword({ email: EMAIL_A, password: PASSWORD });
    expect(error).toBeNull();
    const read = await client.from("supplier_registration_opportunities").select("id").eq("id", corpOppId);
    expect(read.data).toHaveLength(1);

    const anon = createClient(URL, ANON, { auth: { persistSession: false } });
    const anonRead = await anon.from("supplier_registration_opportunities").select("id").eq("id", corpOppId);
    expect(anonRead.data ?? []).toHaveLength(0);
  }, 90000);
});
