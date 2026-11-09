/**
 * Country registry unit tests (Phase F Block 2): worldwide support without a
 * hardcoded whitelist; unknown facts are null, never guessed.
 */
import { describe, expect, it } from "vitest";
import { getCountryEntry, isCountryCurated, isValidRegistryCode, ISO3166_ALPHA2, listCountryRegistry } from "@/server/suppliers/country-registry";

describe("country registry: worldwide coverage", () => {
  it("resolves curated countries with identity + research sources", () => {
    const za = getCountryEntry("ZA")!;
    expect(za.name).toBe("South Africa");
    expect(za.region).toBe("africa");
    expect(za.jurisdictions).toContain("national");
    expect(za.researchSources.length).toBeGreaterThan(0);
    // Facts are null until verified — no fabricated eligibility
    expect(za.foreignSupplierEligible).toBeNull();
    expect(za.localIncorporationRequired).toBeNull();
    expect(za.factsVerifiedAt).toBeNull();
  });

  it("supports ANY valid ISO code with a null-fact fallback (no whitelist)", () => {
    for (const code of ["AQ", "FI", "CL", "TH", "EG", "AR", "NO", "SG"]) {
      const entry = getCountryEntry(code)!;
      expect(entry).not.toBeNull();
      expect(entry.isoCode).toBe(code);
      if (!isCountryCurated(code)) {
        expect(entry.name).toBeNull();
        expect(entry.region).toBeNull();
        expect(entry.foreignSupplierEligible).toBeNull();
        expect(entry.localIncorporationRequired).toBeNull();
        expect(entry.localRepresentativeRequired).toBeNull();
        expect(entry.localTaxRegistrationRequired).toBeNull();
        expect(entry.notes).toMatch(/manual research/i);
      }
    }
  });

  it("normalizes lowercase codes and rejects invalid formats", () => {
    expect(getCountryEntry("za")!.isoCode).toBe("ZA");
    expect(getCountryEntry(" xx")!.isoCode).toBe("XX");
    expect(getCountryEntry("A1")).toBeNull();
    expect(getCountryEntry("ZZZ")).toBeNull();
    expect(getCountryEntry("")).toBeNull();
    expect(getCountryEntry(" z")).toBeNull();
  });

  it("rejects unassigned and exceptionally-reserved codes (real ISO membership, not format)", () => {
    // Format-valid but NOT officially assigned ISO-3166 alpha-2 codes
    for (const bad of ["ZZ", "UK", "AN", "EU", "XK", "QQ"]) {
      expect(getCountryEntry(bad), bad).toBeNull();
    }
  });

  it("accepts valid assigned codes without curated data (worldwide, no whitelist)", () => {
    for (const code of ["FJ", "LI", "MC", "VU", "TL", "IS"]) {
      const entry = getCountryEntry(code)!;
      expect(entry).not.toBeNull();
      expect(entry.isoCode).toBe(code);
      expect(entry.foreignSupplierEligible).toBeNull(); // facts never guessed
    }
  });

  it("handles multilateral XX as an application-specific identifier, not an ISO code", () => {
    expect(isValidRegistryCode("XX")).toBe(true);
    expect(ISO3166_ALPHA2.has("XX")).toBe(false);
    expect(getCountryEntry("XX")!.region).toBe("multilateral");
    // The ISO set itself is complete
    expect(ISO3166_ALPHA2.size).toBe(249);
  });

  it("provides the multilateral XX entry", () => {
    const xx = getCountryEntry("XX")!;
    expect(xx.region).toBe("multilateral");
    expect(xx.jurisdictions).toEqual(["multilateral"]);
    expect(xx.researchSources.some((s) => s.url.includes("ungm.org"))).toBe(true);
  });

  it("covers the African priorities plus global markets", () => {
    const codes = listCountryRegistry().map((e) => e.isoCode);
    for (const c of ["ZA", "ZW", "KE", "NG", "GH", "TZ", "BW", "NA", "MZ", "ZM"]) {
      expect(codes, `African priority ${c}`).toContain(c);
    }
    for (const c of ["GB", "IE", "DE", "US", "CN", "IN", "BR", "AE", "XX"]) {
      expect(codes, `global ${c}`).toContain(c);
    }
  });
});
