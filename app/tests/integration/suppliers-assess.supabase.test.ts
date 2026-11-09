/**
 * Live Supabase parity tests for the Phase F Block 2 assessment service.
 * Skipped unless RUN_SUPABASE_TESTS=1 and Supabase env vars are present.
 *
 * Runs the SAME assessment scenario against the live project and in-memory
 * SQLite, and asserts the outcomes are identical in structure and status —
 * driver parity, not just "it works on one database".
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SupabaseRepository } from "@/server/db/supabase";
import { SqliteRepository } from "@/server/db/sqlite";
import { seedBrands } from "@/server/seed/brands";
import { assessRegistrationOpportunity } from "@/server/suppliers/assess";
import type { NewSupplierRegistrationOpportunity, Repository } from "@/server/db/types";
import { loadEnvFiles } from "../../scripts/lib/load-env";

loadEnvFiles();

const RUN = process.env.RUN_SUPABASE_TESTS === "1";
const URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const ready = RUN && !!URL && !!SERVICE && !!ANON;

const FIXTURE: NewSupplierRegistrationOpportunity = {
  countryCode: "GH", region: "africa", jurisdiction: "national",
  institution: "fx7-Parity Authority", portalName: "fx7 portal",
  registrationUrl: "https://fx7.example/", instructionsUrl: null,
  supplierCategory: "shelving, scaffolding and storage systems", commodityCodes: [],
  eligibilityClass: "international_conditional",
  acceptedSupplierCountries: null,
  localIncorporationRequired: null, localRepresentativeRequired: null,
  localTaxRegistrationRequired: true, internationalBankAccepted: null, localLanguageRequired: null,
  requiredCertifications: ["ISO 9001"],
  registrationFeeAmount: null, registrationFeeCurrency: null,
  registrationDuration: null, renewalNotes: null,
  registrationModel: "open", opensAt: null, closesAt: null,
  sourceId: null, verificationStatus: "needs_verification", lastCheckedAt: "2026-11-09T00:00:00Z",
};

async function runScenario(repo: Repository) {
  const { opportunity } = await repo.upsertRegistrationOpportunity(FIXTURE);
  await repo.upsertRegistrationRequirement({
    opportunityId: opportunity.id, requirementType: "financial",
    name: "Audited financial statements", mandatory: true, appliesTo: [], notes: null,
  });
  const summary = await assessRegistrationOpportunity(repo, opportunity);
  return { opportunity, summary };
}

function shape(summary: Awaited<ReturnType<typeof runScenario>>["summary"]) {
  return summary.results
    .map((r) => ({
      slug: r.brandSlug,
      relevance: r.match.relevance,
      relevanceStatus: r.relevanceRecord.status,
      eligibility: r.eligibility?.status ?? null,
      hasApplication: r.application !== null,
      missingCount: r.eligibility?.missingRequirements.length ?? 0,
    }))
    .sort((a, b) => a.slug.localeCompare(b.slug));
}

describe.skipIf(!ready)("assessment service — Supabase/SQLite parity (live project)", () => {
  let service: SupabaseClient;
  let supaRepo: SupabaseRepository;
  let setupError: string | null = null;

  async function cleanup() {
    const { data: opps } = await service.from("supplier_registration_opportunities").select("id").like("institution", "fx7-%");
    const ids = (opps ?? []).map((o) => o.id);
    if (ids.length > 0) {
      await service.from("supplier_registration_applications").delete().in("opportunity_id", ids);
      await service.from("supplier_registration_brand_relevance").delete().in("opportunity_id", ids);
      await service.from("supplier_registration_requirements").delete().in("opportunity_id", ids);
      await service.from("supplier_registration_events").delete().in("opportunity_id", ids);
      await service.from("supplier_registration_opportunities").delete().in("id", ids);
    }
  }

  beforeAll(async () => {
    try {
      service = createClient(URL, SERVICE, { auth: { persistSession: false } });
      await cleanup();
      supaRepo = new SupabaseRepository(URL, SERVICE);
      const s = await supaRepo.getBrand("soley-b2b");
      const h = await supaRepo.getBrand("huanda-shop");
      if (!s || !h) throw new Error("seed brands missing");
    } catch (err) {
      setupError = err instanceof Error ? err.message.slice(0, 300) : String(err);
      console.warn(`[suppliers-assess.supabase] skipping — setup failed: ${setupError}`);
    }
  }, 90000);

  afterAll(async () => {
    if (!service || setupError) return;
    try { await cleanup(); } catch { /* best-effort */ }
  }, 90000);

  it("produces identical assessment outcomes on both drivers", async ({ skip }) => {
    if (setupError) skip();

    const sqlite = new SqliteRepository(":memory:");
    await seedBrands(sqlite);
    const liteRun = await runScenario(sqlite);

    const supaRun = await runScenario(supaRepo);

    expect(shape(supaRun.summary)).toEqual(shape(liteRun.summary));

    // Concrete expectations for the scenario itself (guards against both
    // drivers being wrong in the same way):
    const sSupa = supaRun.summary.results.find((r) => r.brandSlug === "soley-b2b")!;
    const hSupa = supaRun.summary.results.find((r) => r.brandSlug === "huanda-shop")!;
    expect(sSupa.match.relevance).toBe("high"); // scaffolding
    expect(hSupa.match.relevance).toBe("high"); // shelving/storage
    // conditional acceptance + tax required + missing cert + mandatory req
    expect(sSupa.eligibility?.status).toBe("potentially_eligible");
    expect(hSupa.eligibility?.status).toBe("potentially_eligible");
    expect(sSupa.eligibility?.missingRequirements).toEqual(
      expect.arrayContaining(["ISO 9001", "Audited financial statements"]),
    );

    sqlite.close();
  }, 120000);

  it("preserves human review decisions on recalculation (live)", async ({ skip }) => {
    if (setupError) skip();
    const soley = (await supaRepo.getBrand("soley-b2b"))!;
    const { opportunity, summary } = await runScenario(supaRepo);
    const s1 = summary.results.find((r) => r.brandSlug === "soley-b2b")!;

    await supaRepo.setRegistrationRelevanceStatus(soley.id, s1.relevanceRecord.id, "accepted");
    await supaRepo.setApplicationStatus(soley.id, s1.application!.id, "preparing");

    const rerun = await assessRegistrationOpportunity(supaRepo, opportunity);
    const s2 = rerun.results.find((r) => r.brandSlug === "soley-b2b")!;
    expect(s2.relevanceRecord.status).toBe("accepted");
    expect(s2.application!.status).toBe("preparing");
    expect(s2.application!.humanDecisionAt).toBeTruthy();
    expect(s2.application!.eligibilityStatus).toBe("potentially_eligible"); // data refreshed
  }, 120000);
});
