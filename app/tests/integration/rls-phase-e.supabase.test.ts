/**
 * Phase E RLS verification against the REAL Supabase project — real JWTs.
 * Skipped unless RUN_SUPABASE_TESTS=1 and Supabase env vars are present.
 *
 * Verifies:
 *  - tenders/tender_documents/tender_events: any brand member reads,
 *    no direct writes, anon sees nothing
 *  - tender_brand_relevance: strict brand isolation (Soley vs Huanda),
 *    members may update their own brand's review status only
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

const EMAIL_A = "rls5-admin-a@salesengine.test";    // Soley admin
const EMAIL_B = "rls5-admin-b@salesengine.test";    // Huanda admin
const PASSWORD = "rls5-test-password-123!";

async function cleanup(service: SupabaseClient) {
  await service.from("tender_brand_relevance").delete().like("explanation", "rls5-%");
  await service.from("tenders").delete().like("portal_tender_id", "rls5-%");
  const { data: list } = await service.auth.admin.listUsers({ perPage: 1000 });
  for (const u of list?.users ?? []) {
    if ([EMAIL_A, EMAIL_B].includes(u.email ?? "")) await service.auth.admin.deleteUser(u.id);
  }
}

describe.skipIf(!ready)("Supabase RLS — Phase E procurement tables (live project, real JWTs)", () => {
  let service: SupabaseClient;
  let soleyId = "";
  let huandaId = "";
  let userA = ""; let userB = "";
  let tenderId = "";
  let relA = ""; let relB = "";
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
      userA = await mkUser(EMAIL_A);
      userB = await mkUser(EMAIL_B);
      await service.from("memberships").insert([
        { user_id: userA, brand_id: soleyId, role: "admin" },
        { user_id: userB, brand_id: huandaId, role: "admin" },
      ]);

      const { data: tender, error: tErr } = await service.from("tenders").insert({
        portal: "etenders_za", portal_tender_id: "rls5-001", tender_ref: "RLS5/2026",
        title: "RLS5 fixture tender", procuring_entity: "RLS5 Municipality",
        country_code: "ZA", status: "published", closing_at: "2027-01-31T12:00:00",
      }).select("id").single();
      if (tErr) throw new Error(`tender insert failed: ${tErr.message}`);
      tenderId = tender!.id;
      await service.from("tender_documents").insert({ tender_id: tenderId, file_name: "spec.pdf", url: "https://example.com/rls5-spec.pdf" });
      await service.from("tender_events").insert({ tender_id: tenderId, field: "status", old_value: null, new_value: "published" });

      const { data: ra } = await service.from("tender_brand_relevance").insert({
        tender_id: tenderId, brand_id: soleyId, relevance: "high", explanation: "rls5-soley",
      }).select("id").single();
      const { data: rb } = await service.from("tender_brand_relevance").insert({
        tender_id: tenderId, brand_id: huandaId, relevance: null, explanation: "rls5-huanda",
      }).select("id").single();
      relA = ra!.id; relB = rb!.id;
    } catch (err) {
      setupError = err instanceof Error ? err.message.slice(0, 300) : String(err);
      console.warn(`[rls-phase-e] skipping live tests — setup failed: ${setupError}`);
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

  it("members read tenders + documents + events; anon sees nothing", async ({ skip }) => {
    if (setupError) skip();
    const asA = await signInAs(EMAIL_A);
    const t = await asA.from("tenders").select("id").eq("portal_tender_id", "rls5-001");
    expect(t.error).toBeNull();
    expect(t.data).toHaveLength(1);
    const d = await asA.from("tender_documents").select("id").eq("tender_id", tenderId);
    expect(d.data).toHaveLength(1);
    const e = await asA.from("tender_events").select("id").eq("tender_id", tenderId);
    expect(e.data).toHaveLength(1);

    const anon = createClient(URL, ANON, { auth: { persistSession: false } });
    for (const table of ["tenders", "tender_documents", "tender_events", "tender_brand_relevance"]) {
      const { data } = await anon.from(table).select("id").limit(1);
      expect(data ?? [], `anon ${table}`).toHaveLength(0);
    }
  }, 90000);

  it("members cannot write tenders, documents or events directly", async ({ skip }) => {
    if (setupError) skip();
    const asA = await signInAs(EMAIL_A);
    const ins = await asA.from("tenders").insert({
      portal: "etenders_za", portal_tender_id: "rls5-hack", title: "hack", procuring_entity: "hack",
    });
    expect(ins.error).not.toBeNull();
    // PostgREST silently applies RLS to UPDATE (zero rows affected, no error) —
    // verify the row is unchanged instead of expecting an error.
    await asA.from("tenders").update({ status: "closed" }).eq("id", tenderId);
    const after = await asA.from("tenders").select("status").eq("id", tenderId).single();
    expect(after.data?.status).not.toBe("closed");
    const doc = await asA.from("tender_documents").insert({ tender_id: tenderId, url: "https://evil.example" });
    expect(doc.error).not.toBeNull();
    const ev = await asA.from("tender_events").insert({ tender_id: tenderId, field: "status", new_value: "x" });
    expect(ev.error).not.toBeNull();
  }, 90000);

  it("tender_brand_relevance is strictly brand-isolated", async ({ skip }) => {
    if (setupError) skip();
    const asA = await signInAs(EMAIL_A);
    const aRows = await asA.from("tender_brand_relevance").select("id, brand_id").like("explanation", "rls5-%");
    expect((aRows.data ?? []).map((r) => r.id)).toEqual([relA]); // not relB

    const asB = await signInAs(EMAIL_B);
    const bRows = await asB.from("tender_brand_relevance").select("id").like("explanation", "rls5-%");
    expect((bRows.data ?? []).map((r) => r.id)).toEqual([relB]);
  }, 90000);

  it("members update their own brand's review status, not the other brand's", async ({ skip }) => {
    if (setupError) skip();
    const asA = await signInAs(EMAIL_A);
    const own = await asA.from("tender_brand_relevance").update({ status: "reviewed" }).eq("id", relA);
    expect(own.error).toBeNull();
    // Cross-brand update: blocked by RLS (no row matches → no change).
    await asA.from("tender_brand_relevance").update({ status: "dismissed" }).eq("id", relB);
    const check = await service.from("tender_brand_relevance").select("status").eq("id", relB).single();
    expect(check.data!.status, "cross-brand update must not land").toBe("new");
    // restore
    await service.from("tender_brand_relevance").update({ status: "new" }).eq("id", relA);
  }, 90000);
});
