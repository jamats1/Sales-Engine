/**
 * Phase D unit tests: router eligibility policy (pure), email-pattern
 * generation, and the Hunter adapter against recorded fixtures (the live
 * API is NOT called — no key is configured in CI/dev).
 */
import { describe, expect, it } from "vitest";
import { selectContactProviders } from "@/server/contacts/router";
import { generateEmailCandidates } from "@/server/contacts/email-patterns";
import { HunterProvider } from "@/server/contacts/providers/hunter";
import { isPlausibleEmail, nameFromEmailLocalPart } from "@/server/contacts/types";
import type { BudgetSettings, ProviderSettings } from "@/server/db/types";
import type { ContactProvider } from "@/server/contacts/types";

function fakeProvider(name: string, costTier: "free" | "paid", configured = true): ContactProvider {
  return {
    name, label: name, costTier,
    isConfigured: () => configured,
    setupHint: () => (configured ? null : `${name} needs a key`),
    discoverContacts: async () => [],
  };
}

function settingsRow(partial: Partial<ProviderSettings> & { provider: string }): ProviderSettings {
  return {
    label: partial.provider, kind: "contact", costTier: "free", enabled: true,
    costPerCallCents: 0, monthlyLimitCents: null, dailyCallLimit: null, priority: 100,
    notes: null, updatedAt: "", ...partial,
  };
}

const freeBudget: BudgetSettings = { freeOnly: true, monthlyBudgetCents: 0, dailyCallLimit: null, updatedBy: null, updatedAt: "" };
const paidBudget = (cents: number): BudgetSettings => ({ freeOnly: false, monthlyBudgetCents: cents, dailyCallLimit: null, updatedBy: null, updatedAt: "" });

function input(overrides: Partial<Parameters<typeof selectContactProviders>[0]>) {
  return {
    providers: [], settings: new Map<string, ProviderSettings>(), budget: freeBudget,
    monthlySpendCents: 0, monthlySpendByProvider: new Map<string, number>(),
    dailyPaidCalls: 0, dailyCallsByProvider: new Map<string, number>(),
    ...overrides,
  };
}

describe("router eligibility policy (PERMA §2/§3)", () => {
  it("free providers are eligible with zero budget and no keys (free mode foundation)", () => {
    const free = fakeProvider("team_page", "free");
    const r = selectContactProviders(input({
      providers: [free], settings: new Map([["team_page", settingsRow({ provider: "team_page" })]]),
    }));
    expect(r.eligible.map((e) => e.provider.name)).toEqual(["team_page"]);
    expect(r.skipped).toEqual([]);
  });

  it("paid providers are skipped in free-only mode", () => {
    const paid = fakeProvider("hunter", "paid");
    const r = selectContactProviders(input({
      providers: [paid],
      settings: new Map([["hunter", settingsRow({ provider: "hunter", costTier: "paid" })]]),
    }));
    expect(r.eligible).toEqual([]);
    expect(r.skipped[0]).toMatchObject({ provider: "hunter", reason: "free-only mode" });
  });

  it("paid providers are skipped when the spending limit is zero", () => {
    const paid = fakeProvider("hunter", "paid");
    const r = selectContactProviders(input({
      providers: [paid], budget: paidBudget(0),
      settings: new Map([["hunter", settingsRow({ provider: "hunter", costTier: "paid", costPerCallCents: 10 })]]),
    }));
    expect(r.eligible).toEqual([]);
    expect(r.skipped[0]!.reason).toBe("monthly budget exhausted");
  });

  it("quota exhaustion falls back to the next provider", () => {
    const limited = fakeProvider("a_limited", "free");
    const backup = fakeProvider("b_backup", "free");
    const r = selectContactProviders(input({
      providers: [limited, backup],
      dailyCallsByProvider: new Map([["a_limited", 5]]),
      settings: new Map([
        ["a_limited", settingsRow({ provider: "a_limited", dailyCallLimit: 5, priority: 1 })],
        ["b_backup", settingsRow({ provider: "b_backup", priority: 2 })],
      ]),
    }));
    expect(r.eligible.map((e) => e.provider.name)).toEqual(["b_backup"]);
    expect(r.skipped[0]!.reason).toBe("provider daily call limit reached");
  });

  it("disabled and unconfigured providers are skipped with reasons", () => {
    const off = fakeProvider("off_p", "free");
    const noKey = fakeProvider("nokey_p", "free", false);
    const r = selectContactProviders(input({
      providers: [off, noKey],
      settings: new Map([
        ["off_p", settingsRow({ provider: "off_p", enabled: false })],
        ["nokey_p", settingsRow({ provider: "nokey_p" })],
      ]),
    }));
    expect(r.eligible).toEqual([]);
    expect(r.skipped.map((s) => s.reason)).toEqual(["disabled by admin", "nokey_p needs a key"]);
  });

  it("orders eligible providers by priority", () => {
    const a = fakeProvider("a", "free");
    const b = fakeProvider("b", "free");
    const r = selectContactProviders(input({
      providers: [a, b],
      settings: new Map([
        ["a", settingsRow({ provider: "a", priority: 50 })],
        ["b", settingsRow({ provider: "b", priority: 5 })],
      ]),
    }));
    expect(r.eligible.map((e) => e.provider.name)).toEqual(["b", "a"]);
  });

  it("per-provider monthly spend cap is enforced", () => {
    const paid = fakeProvider("hunter", "paid");
    const r = selectContactProviders(input({
      providers: [paid], budget: paidBudget(100_000),
      monthlySpendByProvider: new Map([["hunter", 490]]),
      settings: new Map([["hunter", settingsRow({ provider: "hunter", costTier: "paid", costPerCallCents: 10, monthlyLimitCents: 500 })]]),
    }));
    // 490 + 10 = 500 → not > 500 → allowed; 491 would block
    expect(r.eligible).toHaveLength(1);
    const r2 = selectContactProviders(input({
      providers: [paid], budget: paidBudget(100_000),
      monthlySpendByProvider: new Map([["hunter", 491]]),
      settings: new Map([["hunter", settingsRow({ provider: "hunter", costTier: "paid", costPerCallCents: 10, monthlyLimitCents: 500 })]]),
    }));
    expect(r2.skipped[0]!.reason).toBe("provider monthly limit reached");
  });
});

describe("email pattern candidates (PERMA §1 free mode)", () => {
  it("generates ordered, normalized candidates", () => {
    expect(generateEmailCandidates("Awa N'Diaye", "Example.COM")).toEqual([
      "awa.ndiaye@example.com", "andiaye@example.com", "awan@example.com", "awa@example.com", "ndiaye@example.com",
    ]);
  });
  it("strips diacritics and handles single names", () => {
    expect(generateEmailCandidates("José García", "huanda.shop")[0]).toBe("jose.garcia@huanda.shop");
    expect(generateEmailCandidates("Madonna", "acme.com")).toEqual(["madonna@acme.com"]);
  });
  it("returns nothing for empty names or domains", () => {
    expect(generateEmailCandidates("", "acme.com")).toEqual([]);
    expect(generateEmailCandidates("Jane Doe", "")).toEqual([]);
  });
});

describe("email plausibility filter", () => {
  it("rejects junk and malformed addresses", () => {
    expect(isPlausibleEmail("info@acme.com")).toBe(true);
    expect(isPlausibleEmail("noreply@acme.com")).toBe(false);
    expect(isPlausibleEmail("example@example.com")).toBe(false);
    expect(isPlausibleEmail("not-an-email")).toBe(false);
    expect(isPlausibleEmail("x@sentry.io")).toBe(false);
  });
  it("derives names from email local parts conservatively", () => {
    expect(nameFromEmailLocalPart("jane.doe")).toBe("Jane Doe");
    expect(nameFromEmailLocalPart("info")).toBeNull();
    expect(nameFromEmailLocalPart("j")).toBeNull();
  });
});

describe("hunter adapter (fixture-based, no live API)", () => {
  const hunter = new HunterProvider();

  it("parses domain-search responses into candidates", async () => {
    process.env.HUNTER_API_KEY = "fixture-key";
    const { resetEnvCache } = await import("@/env");
    resetEnvCache();
    const fixture = {
      data: {
        emails: [{
          value: "Amina.Odhiambo@acme-medical.example", first_name: "Amina", last_name: "Odhiambo",
          position: "Procurement Manager", department: "procurement", confidence: 85,
          linkedin: "https://www.linkedin.com/in/amina-odhiambo",
          sources: [{ uri: "https://acme-medical.example/contact" }],
        }],
      },
    };
    const out = await hunter.discoverContacts({
      brandId: "b1",
      company: { companyId: "c1", displayName: "Acme", normalizedDomain: "acme-medical.example", website: null },
      limit: 5,
      fetchJson: async () => ({ ok: true, status: 200, json: fixture }),
    });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      fullName: "Amina Odhiambo", role: "Procurement Manager",
      email: "amina.odhiambo@acme-medical.example", emailKind: "discovered", confidence: "high",
    });
    delete process.env.HUNTER_API_KEY;
    resetEnvCache();
  });

  it("maps verifier statuses honestly (accept_all is NOT verified)", async () => {
    process.env.HUNTER_API_KEY = "fixture-key";
    const { resetEnvCache } = await import("@/env");
    resetEnvCache();
    const cases = [
      { body: { data: { status: "valid", score: 90 } }, expect: "verified" },
      { body: { data: { status: "accept_all" } }, expect: "accept_all" },
      { body: { data: { status: "invalid" } }, expect: "invalid" },
      { body: { data: { status: "webmail" } }, expect: "unknown" },
    ] as const;
    const orig = globalThis.fetch;
    for (const c of cases) {
      globalThis.fetch = (async () => new Response(JSON.stringify(c.body), { status: 200 })) as typeof fetch;
      const r = await hunter.verifyEmail!("x@y.example");
      expect(r.status).toBe(c.expect);
    }
    globalThis.fetch = orig;
    delete process.env.HUNTER_API_KEY;
    resetEnvCache();
  });
});
