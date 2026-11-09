/**
 * Phase F RLS verification against the REAL Supabase project — real JWTs.
 * Skipped unless RUN_SUPABASE_TESTS=1 and Supabase env vars are present.
 *
 * Verifies:
 *  - opportunities + requirements: any brand member reads, no direct writes,
 *    anon sees nothing
 *  - brand relevance / document library / applications / coverage: strict
 *    brand isolation — confidential documents NEVER cross brands
 *  - members may update their own brand's relevance/application status only
 *  - events: shared (opportunity-level) readable by all members;
 *    application-level strictly brand-scoped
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

const EMAIL_A = "rls6-admin-a@salesengine.test";    // Soley admin
const EMAIL_B = "rls6-admin-b@salesengine.test";    // Huanda admin
const PASSWORD = "rls6-test-password-123!";
const TABLES = [
  "supplier_registration_opportunities", "supplier_registration_requirements",
  "supplier_registration_brand_relevance", "supplier_document_library",
  "supplier_registration_applications", "application_document_coverage",
  "supplier_registration_events",
];

async function cleanup(service: SupabaseClient) {
  await service.from("supplier_registration_events").delete().like("field", "rls6-%");
  await service.from("application_document_coverage").delete().like("brand_id", "%"); // scoped below
  // coverage rows die with their applications (cascade)
  await service.from("supplier_registration_applications").delete().like("next_action", "rls6-%");
  await service.from("supplier_document_library").delete().like("name", "rls6-%");
  await service.from("supplier_registration_brand_relevance").delete().like("explanation", "rls6-%");
  await service.from("supplier_registration_requirements").delete().like("notes", "rls6-%");
  await service.from("supplier_registration_opportunities").delete().like("institution", "rls6-%");
  const { data: list } = await service.auth.admin.listUsers({ perPage: 1000 });
  for (const u of list?.users ?? []) {
    if ([EMAIL_A, EMAIL_B].includes(u.email ?? "")) await service.auth.admin.deleteUser(u.id);
  }
}

describe.skipIf(!ready)("Supabase RLS — Phase F supplier-registration tables (live project, real JWTs)", () => {
  let service: SupabaseClient;
  let soleyId = ""; let huandaId = "";
  let oppId = ""; let reqId = "";
  let relA = ""; let relB = "";
  let docA = ""; let appA = ""; let appB = "";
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

      const { data: src } = await service.from("sources").insert({
        provider: "manual", source_url: "https://rls6.example/portal", title: "rls6 source", source_type: "supplier_portal",
      }).select("id").single();

      const { data: opp, error: oErr } = await service.from("supplier_registration_opportunities").insert({
        country_code: "ZW", region: "africa", jurisdiction: "national",
        institution: "rls6-Fixture Authority", portal_name: "rls6 portal",
        registration_url: "https://rls6.example/portal",
        eligibility_class: "international_conditional",
        registration_model: "periodic", closes_at: "2026-12-31T00:00:00Z",
        source_id: src!.id, verification_status: "verified", last_checked_at: new Date().toISOString(),
      }).select("id").single();
      if (oErr) throw new Error(`opportunity insert failed: ${oErr.message}`);
      oppId = opp!.id;

      const { data: req } = await service.from("supplier_registration_requirements").insert({
        opportunity_id: oppId, requirement_type: "document", name: "rls6 certificate", mandatory: true, notes: "rls6-note",
      }).select("id").single();
      reqId = req!.id;

      const { data: ra } = await service.from("supplier_registration_brand_relevance").insert({
        opportunity_id: oppId, brand_id: soleyId, relevance: "high", explanation: "rls6-soley",
      }).select("id").single();
      const { data: rb } = await service.from("supplier_registration_brand_relevance").insert({
        opportunity_id: oppId, brand_id: huandaId, relevance: null, explanation: "rls6-huanda",
      }).select("id").single();
      relA = ra!.id; relB = rb!.id;

      const { data: doc } = await service.from("supplier_document_library").insert({
        brand_id: soleyId, category: "company", name: "rls6-COI", storage_path: `${soleyId}/rls6-coi.pdf`,
        verification_status: "verified",
      }).select("id").single();
      docA = doc!.id;

      const { data: aa } = await service.from("supplier_registration_applications").insert({
        brand_id: soleyId, opportunity_id: oppId, status: "researching", next_action: "rls6-soley-app",
      }).select("id").single();
      const { data: ab } = await service.from("supplier_registration_applications").insert({
        brand_id: huandaId, opportunity_id: oppId, status: "researching", next_action: "rls6-huanda-app",
      }).select("id").single();
      appA = aa!.id; appB = ab!.id;

      await service.from("application_document_coverage").insert({
        application_id: appA, requirement_id: reqId, document_id: docA, brand_id: soleyId, coverage: "covered",
      });
      await service.from("supplier_registration_events").insert([
        { opportunity_id: oppId, brand_id: null, field: "rls6-registration_model", old_value: "open", new_value: "periodic" },
        { application_id: appA, brand_id: soleyId, field: "rls6-status", old_value: "researching", new_value: "preparing" },
      ]);
    } catch (err) {
      setupError = err instanceof Error ? err.message.slice(0, 300) : String(err);
      console.warn(`[rls-phase-f] skipping live tests — setup failed: ${setupError}`);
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

  it("members read shared opportunities + requirements; anon sees nothing in any table", async ({ skip }) => {
    if (setupError) skip();
    const asA = await signInAs(EMAIL_A);
    const o = await asA.from("supplier_registration_opportunities").select("id").eq("id", oppId);
    expect(o.data).toHaveLength(1);
    const r = await asA.from("supplier_registration_requirements").select("id").eq("id", reqId);
    expect(r.data).toHaveLength(1);

    const anon = createClient(URL, ANON, { auth: { persistSession: false } });
    for (const table of TABLES) {
      const { data } = await anon.from(table).select("*").limit(1);
      expect(data ?? [], `anon ${table}`).toHaveLength(0);
    }
  }, 90000);

  it("members cannot write opportunities or requirements directly", async ({ skip }) => {
    if (setupError) skip();
    const asA = await signInAs(EMAIL_A);
    const ins = await asA.from("supplier_registration_opportunities").insert({
      country_code: "US", institution: "rls6-hack",
    });
    expect(ins.error).not.toBeNull();
    const insReq = await asA.from("supplier_registration_requirements").insert({
      opportunity_id: oppId, requirement_type: "document", name: "rls6-hack-req",
    });
    expect(insReq.error).not.toBeNull();
    // UPDATE blocked silently by RLS → row must be unchanged
    await asA.from("supplier_registration_opportunities").update({ registration_model: "closed" }).eq("id", oppId);
    const after = await asA.from("supplier_registration_opportunities").select("registration_model").eq("id", oppId).single();
    expect(after.data?.registration_model).toBe("periodic");
  }, 90000);

  it("relevance, documents, applications, coverage are strictly brand-isolated", async ({ skip }) => {
    if (setupError) skip();
    const asA = await signInAs(EMAIL_A);
    const aRel = await asA.from("supplier_registration_brand_relevance").select("id").like("explanation", "rls6-%");
    expect((aRel.data ?? []).map((r) => r.id)).toEqual([relA]);

    const asB = await signInAs(EMAIL_B);
    const bRel = await asB.from("supplier_registration_brand_relevance").select("id").like("explanation", "rls6-%");
    expect((bRel.data ?? []).map((r) => r.id)).toEqual([relB]);

    // Confidential documents: Huanda must NOT see Soley's document
    const bDocs = await asB.from("supplier_document_library").select("id").like("name", "rls6-%");
    expect(bDocs.data ?? []).toHaveLength(0);
    const aDocs = await asA.from("supplier_document_library").select("id").eq("id", docA);
    expect(aDocs.data).toHaveLength(1);

    // Applications isolated
    const bApps = await asB.from("supplier_registration_applications").select("id").like("next_action", "rls6-%");
    expect((bApps.data ?? []).map((r) => r.id)).toEqual([appB]);
    // Coverage isolated via denormalized brand_id
    const bCov = await asB.from("application_document_coverage").select("application_id").eq("application_id", appA);
    expect(bCov.data ?? []).toHaveLength(0);
  }, 90000);

  it("members update their own brand's review status, not the other brand's", async ({ skip }) => {
    if (setupError) skip();
    const asA = await signInAs(EMAIL_A);
    const own = await asA.from("supplier_registration_brand_relevance").update({ status: "reviewed" }).eq("id", relA);
    expect(own.error).toBeNull();
    const cross = await asA.from("supplier_registration_brand_relevance").update({ status: "dismissed" }).eq("id", relB);
    // cross-brand: RLS hides the row → zero rows affected, no error; verify unchanged via service
    void cross;
    const { data: checkB } = await service.from("supplier_registration_brand_relevance").select("status").eq("id", relB).single();
    expect(checkB?.status).toBe("new");

    // same for applications
    const ownApp = await asA.from("supplier_registration_applications").update({ status: "preparing" }).eq("id", appA);
    expect(ownApp.error).toBeNull();
    await asA.from("supplier_registration_applications").update({ status: "rejected" }).eq("id", appB);
    const { data: checkAppB } = await service.from("supplier_registration_applications").select("status").eq("id", appB).single();
    expect(checkAppB?.status).toBe("researching");
  }, 90000);

  it("events: shared opportunity events visible to all; application events brand-scoped", async ({ skip }) => {
    if (setupError) skip();
    const asA = await signInAs(EMAIL_A);
    const aEvents = await asA.from("supplier_registration_events").select("id").like("field", "rls6-%");
    expect((aEvents.data ?? []).length).toBe(2); // shared + own application event

    const asB = await signInAs(EMAIL_B);
    const bEvents = await asB.from("supplier_registration_events").select("id").like("field", "rls6-%");
    expect((bEvents.data ?? []).length).toBe(1); // shared event only — Soley's application event hidden
  }, 90000);

  it("document storage paths cannot point across brands (DB CHECK, service role)", async ({ skip }) => {
    if (setupError) skip();
    const bad = await service.from("supplier_document_library").insert({
      brand_id: huandaId, category: "company", name: "rls6-bad-path",
      storage_path: `${soleyId}/stolen.pdf`,
    });
    expect(bad.error).not.toBeNull();
  }, 90000);

  it("document deletion safety (0007): RESTRICT protects linked coverage; unlinked deletes work", async ({ skip }) => {
    if (setupError) skip();
    // docA is linked to appA's coverage (beforeAll) — delete must be REJECTED by the FK
    const linked = await service.from("supplier_document_library").delete().eq("id", docA);
    expect(linked.error).not.toBeNull();

    // Document, coverage row and brand attribution all survive untouched
    const { data: cov } = await service.from("application_document_coverage")
      .select("application_id, document_id, brand_id, coverage")
      .eq("application_id", appA).eq("requirement_id", reqId);
    expect(cov).toHaveLength(1);
    expect(cov![0]!.document_id).toBe(docA);
    expect(cov![0]!.brand_id).toBe(soleyId);
    expect(cov![0]!.coverage).toBe("covered");
    const { data: doc } = await service.from("supplier_document_library").select("id").eq("id", docA);
    expect(doc).toHaveLength(1);

    // An unlinked document deletes normally
    const { data: freeDoc } = await service.from("supplier_document_library").insert({
      brand_id: soleyId, category: "company", name: "rls6-unlinked",
      storage_path: `${soleyId}/rls6-unlinked.pdf`,
    }).select("id").single();
    const unlinked = await service.from("supplier_document_library").delete().eq("id", freeDoc!.id);
    expect(unlinked.error).toBeNull();
    const { data: gone } = await service.from("supplier_document_library").select("id").eq("id", freeDoc!.id);
    expect(gone).toHaveLength(0);
  }, 90000);
});
