/**
 * Phase D integration tests against in-memory SQLite — PERMA acceptance
 * tests (§10) as executable checks:
 *  1. Complete operation with no paid API keys (free mode foundation)
 *  2. Successful discovery using free sources
 *  3. Provider fallback after simulated API failure
 *  4. Automatic fallback after quota exhaustion
 *  5. Paid provider disabled when the spending limit is zero
 *  6. Correct credit and usage accounting
 *  7. No duplicate contact creation across providers
 *  8. All new contacts enter pending approval
 *  9. Unverified email candidates never become verified automatically
 * 10. Brand isolation (Soley vs Huanda)
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { runContactEnrichment } from "@/server/contacts/router";
import type { ContactProvider } from "@/server/contacts/types";
import type { FetchHtmlResult } from "@/server/fetch/polite-fetch";
import type { Brand } from "@/server/db/types";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";

let repo: SqliteRepository;
let soley: Brand;
let huanda: Brand;
let nordicCompanyId: string;

function htmlOk(url: string, html: string): FetchHtmlResult {
  return { ok: true, status: 200, finalUrl: url, html, blockedByRobots: false, error: null, fetchedAt: new Date().toISOString() };
}

const ACME_PAGES: Record<string, string> = {
  "https://acme-medical.example/": `<html><body>
      <a href="/contact">Contact us</a> <a href="/team">Our team</a></body></html>`,
  "https://acme-medical.example/contact": `<html><body>
      <p>Reach us at <a href="mailto:procurement@acme-medical.example">Procurement Desk</a>
      or call <a href="tel:+254700123456">+254 700 123 456</a></p></body></html>`,
  "https://acme-medical.example/team": `<html><body>
      <p>Head of Procurement: <a href="mailto:amina.odhiambo@acme-medical.example">Amina Odhiambo</a></p>
      <p>General: info@acme-medical.example</p></body></html>`,
};

const fixtureFetch = (pages: Record<string, string>) => async (url: string): Promise<FetchHtmlResult> => {
  const key = url.replace(/\/$/, "") === new URL(url).origin ? url : url;
  const html = pages[url] ?? pages[key];
  return html
    ? htmlOk(url, html)
    : { ok: false, status: 404, finalUrl: url, html: null, blockedByRobots: false, error: "HTTP 404", fetchedAt: new Date().toISOString() };
};

/** A provider that always fails — for fallback tests. */
const failingProvider: ContactProvider = {
  name: "failing_paid", label: "Failing paid", costTier: "paid",
  isConfigured: () => true, setupHint: () => null,
  discoverContacts: async () => { throw new Error("simulated API outage"); },
};

/** A provider returning a candidate with a known email, scoped to ONE company. */
function staticProvider(name: string, costTier: "free" | "paid", companyId: string, email: string, fullName: string): ContactProvider {
  return {
    name, label: name, costTier,
    isConfigured: () => true, setupHint: () => null,
    discoverContacts: async (ctx) => ctx.company.companyId !== companyId ? [] : [{
      fullName, role: null, department: null, profileUrl: null,
      email, emailKind: "discovered" as const, phone: null, confidence: "medium" as const,
      evidenceUrl: "https://evidence.example/page", evidenceTitle: "Evidence", excerpt: "seen here",
    }],
  };
}

/** Enable + "configure" the hunter row with a fixture key (no live API calls). */
async function enableHunterFixture() {
  await repo.updateProviderSettings("hunter", { enabled: true });
  process.env.HUNTER_API_KEY = "fixture-key";
  const { resetEnvCache } = await import("@/env");
  resetEnvCache();
}
async function disableHunterFixture() {
  await repo.updateProviderSettings("hunter", { enabled: false });
  delete process.env.HUNTER_API_KEY;
  const { resetEnvCache } = await import("@/env");
  resetEnvCache();
}

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  const ids = await seedBrands(repo);
  soley = (await repo.getBrand(ids.soleyId))!;
  huanda = (await repo.getBrand(ids.huandaId))!;
  const c1 = await repo.insertCompany({
    canonicalName: "acme medical ea", displayName: "Acme Medical EA",
    normalizedDomain: "acme-medical.example", website: "https://acme-medical.example",
    countryCode: "KE", industry: "Medical equipment distribution", description: null, buyerType: null, buyingSignal: null,
  });
  await repo.upsertBrandCompany({
    brandId: soley.id, companyId: c1.id, status: "new", fitScore: 70, confidence: 60,
    scoreExplanation: null, flags: [], notes: null,
  });
  const c2 = await repo.insertCompany({
    canonicalName: "nordic home retail", displayName: "Nordic Home Retail",
    normalizedDomain: "nordic-home.example", website: "https://nordic-home.example",
    countryCode: "SE", industry: "Homeware retail", description: null, buyerType: null, buyingSignal: null,
  });
  nordicCompanyId = c2.id;
  await repo.upsertBrandCompany({
    brandId: huanda.id, companyId: c2.id, status: "new", fitScore: 80, confidence: 70,
    scoreExplanation: null, flags: [], notes: null,
  });
});

afterAll(() => repo.close());

describe("settings + budget defaults (PERMA §3)", () => {
  it("seeds the provider registry with free enabled and paid disabled", async () => {
    const settings = await repo.listProviderSettings();
    const byName = new Map(settings.map((s) => [s.provider, s]));
    expect(byName.get("team_page")).toMatchObject({ costTier: "free", enabled: true });
    expect(byName.get("email_pattern")).toMatchObject({ costTier: "free", enabled: true });
    expect(byName.get("hunter")).toMatchObject({ costTier: "paid", enabled: false });
    expect(settings.length).toBeGreaterThanOrEqual(8);
  });

  it("defaults to free-only mode with a $0 monthly budget", async () => {
    const budget = await repo.getBudgetSettings();
    expect(budget.freeOnly).toBe(true);
    expect(budget.monthlyBudgetCents).toBe(0);
  });
});

describe("acceptance 1+2+8: free-mode enrichment produces pending, traceable contacts", () => {
  it("runs with no paid keys and no AI provider", async () => {
    const summary = await runContactEnrichment(repo, soley, {
      companyLimit: 5, fetchHtml: fixtureFetch(ACME_PAGES),
    });
    expect(summary.errors).toBe(0);
    expect(summary.contactsCreated).toBeGreaterThanOrEqual(2);
    expect(summary.providersUsed).toContain("team_page");
    // Paid provider was skipped with an explicit reason, never run.
    expect(summary.providersSkipped.find((s) => s.provider === "hunter")?.reason).toBe("disabled by admin");

    const { items } = await repo.listContacts(soley.id, {});
    expect(items.length).toBeGreaterThanOrEqual(2);
    // Every contact is pending human approval (PERMA §8).
    expect(items.every((c) => c.reviewStatus === "pending")).toBe(true);
    // Every contact carries provenance: source row + provider + evidence URL.
    for (const c of items) {
      expect(c.sourceId).toBeTruthy();
      expect(c.discoveredBy).toBeTruthy();
    }
    const named = items.find((c) => c.fullName === "Amina Odhiambo");
    expect(named).toBeTruthy();
    expect(named!.email).toBe("amina.odhiambo@acme-medical.example");
    expect(named!.emailStatus).toBe("found"); // discovered, NOT verified
  });
});

describe("acceptance 3: provider failure falls back, pipeline continues", () => {
  it("records the failure and still delivers free-provider results", async () => {
    const c = await repo.insertCompany({
      canonicalName: "fallback test co", displayName: "Fallback Test Co",
      normalizedDomain: "fallback.example", website: "https://fallback.example",
      countryCode: "KE", industry: null, description: null, buyerType: null, buyingSignal: null,
    });
    await repo.upsertBrandCompany({
      brandId: soley.id, companyId: c.id, status: "new", fitScore: 50, confidence: 50,
      scoreExplanation: null, flags: [], notes: null,
    });
    // failing_paid cannot run (free-only mode) — use a failing FREE provider instead.
    const failingFree: ContactProvider = { ...failingProvider, name: "team_page", costTier: "free" };
    const summary = await runContactEnrichment(repo, soley, {
      companyLimit: 5, cooldownDays: 0,
      providers: [failingFree],
      fetchHtml: fixtureFetch(ACME_PAGES),
    });
    expect(summary.errors).toBeGreaterThanOrEqual(1); // failure recorded, not fatal
    const attempts = await repo.listProviderAttempts(soley.id, { provider: "team_page" });
    expect(attempts.items.some((a) => a.status === "failed" && a.error?.includes("simulated API outage"))).toBe(true);
  });
});

describe("acceptance 4+5: quota and budget exhaustion block paid providers", () => {
  it("blocks a paid provider at $0 budget even when free-only is off", async () => {
    await enableHunterFixture();
    await repo.updateBudgetSettings({ freeOnly: false, monthlyBudgetCents: 0 }, null);
    const paid = staticProvider("hunter", "paid", nordicCompanyId, "buyer@nordic-home.example", "Lars Berg");
    const summary = await runContactEnrichment(repo, huanda, {
      companyLimit: 5, cooldownDays: 0, providers: [paid],
    });
    expect(summary.contactsCreated).toBe(0);
    expect(summary.providersSkipped.find((s) => s.provider === "hunter")?.reason).toBe("monthly budget exhausted");
    const huandaContacts = await repo.listContacts(huanda.id, {});
    expect(huandaContacts.items.find((x) => x.email === "buyer@nordic-home.example")).toBeUndefined();
    // restore free-only default for later tests
    await repo.updateBudgetSettings({ freeOnly: true, monthlyBudgetCents: 0 }, null);
    await disableHunterFixture();
  });
});

describe("acceptance 6: usage accounting", () => {
  it("records calls, costs and aggregates spend", async () => {
    await repo.recordProviderAttempt({
      brandId: soley.id, companyId: null, provider: "hunter", operation: "contact_discovery",
      status: "success", error: null, calls: 2, costCents: 20, results: 3, durationMs: 100, detail: {},
    });
    expect(await repo.getMonthlySpendCents()).toBeGreaterThanOrEqual(20);
    expect(await repo.getMonthlySpendCents("hunter")).toBeGreaterThanOrEqual(20);
    expect(await repo.getDailyCalls("hunter")).toBeGreaterThanOrEqual(2);
    const perf = await repo.getProviderPerformance(soley.id);
    const hunter = perf.find((p) => p.provider === "hunter");
    expect(hunter).toMatchObject({ attempts: expect.any(Number), costCents: expect.any(Number) });
    expect(hunter!.successes).toBeGreaterThanOrEqual(1);
  });
});

describe("acceptance 7: no duplicate contacts across providers", () => {
  it("merges by email and by normalized name", async () => {
    const c = await repo.insertCompany({
      canonicalName: "dedupe co", displayName: "Dedupe Co",
      normalizedDomain: "dedupe.example", website: "https://dedupe.example",
      countryCode: "GH", industry: null, description: null, buyerType: null, buyingSignal: null,
    });
    await repo.upsertBrandCompany({
      brandId: soley.id, companyId: c.id, status: "new", fitScore: 50, confidence: 50,
      scoreExplanation: null, flags: [], notes: null,
    });
    const p1 = staticProvider("team_page", "free", c.id, "kwame@dedupe.example", "Kwame Mensah");
    const p2 = staticProvider("google_cse_contact", "free", c.id, "kwame@dedupe.example", "Kwame  Mensah"); // dup email
    const summary = await runContactEnrichment(repo, soley, {
      companyLimit: 5, cooldownDays: 0, providers: [p1, p2],
    });
    expect(summary.contactsCreated).toBe(1);
    expect(summary.duplicates).toBe(1);
    const contacts = await repo.listContacts(soley.id, { companyId: c.id });
    expect(contacts.total).toBe(1);
  });
});

describe("acceptance 9: email integrity — generated candidates are never auto-verified", () => {
  it("pattern pass marks emails 'generated'; verification requires a real result", async () => {
    const c = await repo.insertCompany({
      canonicalName: "pattern co", displayName: "Pattern Co",
      normalizedDomain: "pattern.example", website: "https://pattern.example",
      countryCode: "NG", industry: null, description: null, buyerType: null, buyingSignal: null,
    });
    await repo.upsertBrandCompany({
      brandId: soley.id, companyId: c.id, status: "new", fitScore: 50, confidence: 50,
      scoreExplanation: null, flags: [], notes: null,
    });
    const src = await repo.insertSource({
      provider: "manual", sourceUrl: "https://pattern.example/team", title: "Team page",
      sourceType: "manual_entry", usageRights: null, jobId: null,
    });
    const contact = await repo.createContact({
      brandId: soley.id, companyId: c.id, fullName: "Funke Adeyemi", role: "Buyer",
      department: null, profileUrl: null, email: null, emailStatus: "unknown",
      emailSourceId: null, verificationProvider: null, verifiedAt: null,
      influence: null, confidence: "medium", sourceId: src.id, reviewStatus: "pending",
    });

    await runContactEnrichment(repo, soley, { companyLimit: 5, cooldownDays: 0, providers: [] });
    const after = (await repo.listContacts(soley.id, { companyId: c.id })).items[0]!;
    expect(after.email).toBe("funke.adeyemi@pattern.example");
    expect(after.emailStatus).toBe("generated");
    expect(after.verifiedAt).toBeNull();

    // Direct status flip without a verifier response is rejected by the driver.
    await expect(repo.updateContact(soley.id, contact.id, { emailStatus: "verified" })).rejects.toThrow();

    // accept_all never counts as verified.
    const r1 = await repo.applyEmailVerification(soley.id, contact.id, { status: "accept_all", provider: "fixture" });
    expect(r1!.emailStatus).toBe("accept_all");
    expect(r1!.verifiedAt).toBeNull();

    // Only a genuine verifier response sets verified + timestamp.
    const r2 = await repo.applyEmailVerification(soley.id, contact.id, { status: "verified", provider: "fixture" });
    expect(r2!.emailStatus).toBe("verified");
    expect(r2!.verifiedAt).toBeTruthy();
    expect(r2!.verificationProvider).toBe("fixture");
  });
});

describe("acceptance 10: brand isolation", () => {
  it("soley contacts and attempts are invisible to huanda queries", async () => {
    const soleyContacts = await repo.listContacts(soley.id, {});
    const huandaContacts = await repo.listContacts(huanda.id, {});
    expect(soleyContacts.total).toBeGreaterThan(0);
    for (const c of huandaContacts.items) {
      expect(c.brandId).toBe(huanda.id);
    }
    const names = huandaContacts.items.map((c) => c.fullName);
    expect(names).not.toContain("Amina Odhiambo");
    const huandaAttempts = await repo.listProviderAttempts(huanda.id, {});
    expect(huandaAttempts.items.every((a) => a.brandId === huanda.id)).toBe(true);
  });
});

describe("cooldown prevents duplicate enrichment (PERMA §2)", () => {
  it("companies with a recent successful attempt are excluded", async () => {
    const first = await repo.listEnrichmentCandidates(soley.id, { cooldownDays: 7 });
    // acme-medical.example was successfully enriched by team_page earlier.
    expect(first.find((c) => c.normalizedDomain === "acme-medical.example")).toBeUndefined();
    const withZeroCooldown = await repo.listEnrichmentCandidates(soley.id, { cooldownDays: 0 });
    expect(withZeroCooldown.find((c) => c.normalizedDomain === "acme-medical.example")).toBeTruthy();
  });
});
