import { describe, expect, it } from "vitest";
import { isGenericPlatformDomain, normalizeDomain, normalizeWebsite } from "@/server/normalize/domain";
import { identityKey, normalizeCompanyName } from "@/server/normalize/name";
import { isValidCountryCode } from "@/lib/countries";

describe("normalizeDomain", () => {
  it("canonicalizes URLs to bare domains", () => {
    expect(normalizeDomain("https://www.Example.COM/path?q=1")).toBe("example.com");
    expect(normalizeDomain("http://shop.example.co.uk/a")).toBe("shop.example.co.uk");
    expect(normalizeDomain("example.com")).toBe("example.com");
    expect(normalizeDomain("www.example.com")).toBe("example.com");
  });
  it("rejects invalid input", () => {
    expect(normalizeDomain("")).toBeNull();
    expect(normalizeDomain(null)).toBeNull();
    expect(normalizeDomain("not a domain")).toBeNull();
    expect(normalizeDomain("localhost")).toBeNull();
    expect(normalizeDomain("192.168.0.1")).toBeNull();
  });
  it("normalizeWebsite yields canonical https URL", () => {
    expect(normalizeWebsite("http://www.example.com/x")).toBe("https://example.com");
  });
  it("flags generic platform domains", () => {
    expect(isGenericPlatformDomain("facebook.com")).toBe(true);
    expect(isGenericPlatformDomain("acme.co.za")).toBe(false);
  });
});

describe("normalizeCompanyName", () => {
  it("strips legal suffixes and punctuation", () => {
    expect(normalizeCompanyName("Acme Engineering (Pty) Ltd.")).toBe("acme engineering");
    expect(normalizeCompanyName("Dunelm Group plc")).toBe("dunelm");
    expect(normalizeCompanyName("Shoprite Holdings Ltd")).toBe("shoprite");
  });
  it("is stable and case-insensitive", () => {
    expect(normalizeCompanyName("ACME & SONS")).toBe(normalizeCompanyName("acme and sons"));
  });
  it("handles diacritics", () => {
    expect(normalizeCompanyName("Café Müller GmbH")).toBe("cafe muller");
  });
});

describe("identityKey", () => {
  it("prefers domain identity", () => {
    expect(identityKey("example.com", "Example Ltd", "GB")).toBe("d:example.com");
  });
  it("falls back to normalized name + country", () => {
    expect(identityKey(null, "Example Ltd", "gb")).toBe("n:example|GB");
  });
});

describe("country codes", () => {
  it("validates ISO alpha-2", () => {
    expect(isValidCountryCode("ZA")).toBe(true);
    expect(isValidCountryCode("GB")).toBe(true);
    expect(isValidCountryCode("XX")).toBe(false);
    expect(isValidCountryCode("ZAR")).toBe(false);
  });
});
