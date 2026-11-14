/**
 * Found during a full-app audit: the Business Profile page (Settings >
 * Project Scope > a business) has real, working fields for Industries,
 * Buyer personas, Target countries etc. - but saving it only ever wrote
 * to business_profile, a table the real scoring engine (fitScore.ts)
 * never reads. Editing "Industries" there looked like it should change
 * targeting and silently did nothing - a real trap, not a missing
 * feature.
 *
 * Fixed by having updateBusinessProfileAction also update targetConfig
 * (the table fitScore.ts actually reads): Industries/Buyer personas map
 * directly onto existing targetConfig fields; four keyword lists and
 * country codes that have no business_profile equivalent at all (hand-
 * tuned matching keywords - "mine"/"borehole" for an industrial business
 * - can't be derived from anything) got their own new form fields instead
 * of being dropped or guessed.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { computeFitScore } from "@/server/scoring/fitScore";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";
process.env.SESSION_SECRET ||= "test-secret-0123456789abcdef";

let fakeUserId = "";
let fakeBrandId = "";
vi.mock("@/server/auth/session", () => ({
  getSessionUser: async () => ({ id: fakeUserId, email: "admin@internal.example", name: "Admin" }),
  getActiveBrandId: async () => fakeBrandId,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

let repo: SqliteRepository;
let soleyId: string;

beforeEach(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  ({ soleyId } = await seedBrands(repo));
  fakeUserId = await repo.createUser("admin@internal.example", "Admin", "unused-hash");
  await repo.addMembership(fakeUserId, soleyId, "admin");
  fakeBrandId = soleyId;
});

afterAll(() => repo?.close());

function formData(fields: Record<string, string>) {
  const fd = new FormData();
  fd.set("brandId", soleyId);
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

describe("business profile save also updates the real scoring config (0022)", () => {
  it("Industries and Buyer personas land in targetConfig.industries / .buyerTypes", async () => {
    const { updateBusinessProfileAction } = await import("@/server/business-actions");
    const r = await updateBusinessProfileAction({ error: null }, formData({
      industries: "widgets\nsprockets",
      buyerPersonas: "procurement lead\nplant manager",
    }));
    expect(r.error).toBeNull();

    const brand = (await repo.getBrand(soleyId))!;
    expect(brand.targetConfig.industries).toEqual(["widgets", "sprockets"]);
    expect(brand.targetConfig.buyerTypes).toEqual(["procurement lead", "plant manager"]);
  });

  it("the four keyword lists and country codes save into targetConfig with no business_profile equivalent", async () => {
    const { updateBusinessProfileAction } = await import("@/server/business-actions");
    const r = await updateBusinessProfileAction({ error: null }, formData({
      scoringCountries: "gb\nie",
      scoringIndustryKeywords: "widget\nsprocket\nfactory",
      scoringBuyerKeywords: "procurement\nplant manager",
      scoringSignalKeywords: "rfq\ntender",
      scoringNegativeKeywords: "fashion\nbanking",
    }));
    expect(r.error).toBeNull();

    const brand = (await repo.getBrand(soleyId))!;
    expect(brand.targetConfig.defaultCountries).toEqual(["GB", "IE"]); // normalized to uppercase
    expect(brand.targetConfig.industryKeywords).toEqual(["widget", "sprocket", "factory"]);
    expect(brand.targetConfig.buyerKeywords).toEqual(["procurement", "plant manager"]);
    expect(brand.targetConfig.signalKeywords).toEqual(["rfq", "tender"]);
    expect(brand.targetConfig.negativeKeywords).toEqual(["fashion", "banking"]);
  });

  it("a saved change actually moves a real company's fit score - proving the sync isn't cosmetic", async () => {
    const { updateBusinessProfileAction } = await import("@/server/business-actions");
    const company = await repo.insertCompany({
      canonicalName: "acme widgets", displayName: "Acme Widgets", normalizedDomain: "acmewidgets.test",
      website: "https://acmewidgets.test", countryCode: "GB", industry: "widget manufacturing",
      description: null, buyerType: null, buyingSignal: null,
    });
    const brandBefore = (await repo.getBrand(soleyId))!;
    const companyInput = {
      displayName: company.displayName, countryCode: company.countryCode, industry: company.industry,
      description: null, buyerType: null, buyingSignal: null,
    };
    const scoreBefore = computeFitScore({ company: companyInput, brand: brandBefore });

    // A real form submission always carries forward every field's current
    // value (the UI pre-fills every textarea with defaultValue) - only
    // the one field actually being changed differs from what's already
    // there. Replicating that here, same as the real browser would.
    await updateBusinessProfileAction({ error: null }, formData({
      industries: brandBefore.targetConfig.industries.join("\n"),
      buyerPersonas: brandBefore.targetConfig.buyerTypes.join("\n"),
      scoringCountries: "gb", // the actual change under test
      scoringIndustryKeywords: [...brandBefore.targetConfig.industryKeywords, "widget"].join("\n"),
      scoringBuyerKeywords: brandBefore.targetConfig.buyerKeywords.join("\n"),
      scoringSignalKeywords: brandBefore.targetConfig.signalKeywords.join("\n"),
      scoringNegativeKeywords: (brandBefore.targetConfig.negativeKeywords ?? []).join("\n"),
    }));

    const brandAfter = (await repo.getBrand(soleyId))!;
    const scoreAfter = computeFitScore({ company: companyInput, brand: brandAfter });
    expect(scoreAfter.total).toBeGreaterThan(scoreBefore.total);
    // The unrelated, carried-forward fields must survive untouched.
    expect(brandAfter.targetConfig.industries).toEqual(brandBefore.targetConfig.industries);
  });

  it("a blank submission for any scoring field keeps the existing value instead of wiping it - the real-world case for both actual businesses today, whose business_profile has never been filled in", async () => {
    const { updateBusinessProfileAction } = await import("@/server/business-actions");
    const brandBefore = (await repo.getBrand(soleyId))!;
    expect(brandBefore.targetConfig.industries.length).toBeGreaterThan(0); // real seeded data, not empty
    expect(brandBefore.targetConfig.industryKeywords.length).toBeGreaterThan(0);

    // Simulates opening the real page today (business_profile is empty) and
    // saving without touching ANY of the scoring fields - the exact
    // real-world scenario (both actual businesses have an empty
    // business_profile right now) that would have silently wiped real
    // targeting data with no guard in place. Two layers protect this in
    // practice: the UI's defaultValue carries the real value forward on
    // every normal submission, and this action-level guard holds even if
    // a future form, or a direct call, sends a field blank.
    await updateBusinessProfileAction({ error: null }, formData({ description: "unrelated edit" }));

    const brandAfter = (await repo.getBrand(soleyId))!;
    expect(brandAfter.targetConfig.industries).toEqual(brandBefore.targetConfig.industries);
    expect(brandAfter.targetConfig.buyerTypes).toEqual(brandBefore.targetConfig.buyerTypes);
    expect(brandAfter.targetConfig.defaultCountries).toEqual(brandBefore.targetConfig.defaultCountries);
    expect(brandAfter.targetConfig.industryKeywords).toEqual(brandBefore.targetConfig.industryKeywords);
    expect(brandAfter.targetConfig.buyerKeywords).toEqual(brandBefore.targetConfig.buyerKeywords);
    expect(brandAfter.targetConfig.signalKeywords).toEqual(brandBefore.targetConfig.signalKeywords);
    expect(brandAfter.targetConfig.negativeKeywords).toEqual(brandBefore.targetConfig.negativeKeywords);
  });

  it("positioning and geography are left untouched - this form doesn't manage them", async () => {
    const brandBefore = (await repo.getBrand(soleyId))!;
    const { updateBusinessProfileAction } = await import("@/server/business-actions");
    await updateBusinessProfileAction({ error: null }, formData({ industries: "widgets" }));
    const brandAfter = (await repo.getBrand(soleyId))!;
    expect(brandAfter.targetConfig.positioning).toBe(brandBefore.targetConfig.positioning);
    expect(brandAfter.targetConfig.geography).toBe(brandBefore.targetConfig.geography);
  });
});
