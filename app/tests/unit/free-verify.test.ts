/**
 * Free email verification (no API key, no cost) - real checks, not
 * mocked: mailchecker's disposable-domain blocklist + deep-email-validator's
 * syntax/typo/MX lookups. These do real DNS lookups, same as the
 * production code path - a real network dependency for this test file,
 * consistent with how this app's other provider tests work against real
 * endpoints where one exists for free.
 */
import { describe, expect, it } from "vitest";
import { FreeVerifyProvider } from "@/server/contacts/providers/free-verify";

const provider = new FreeVerifyProvider();

describe("FreeVerifyProvider", () => {
  it("needs no configuration - always ready, no key required", () => {
    expect(provider.isConfigured()).toBe(true);
    expect(provider.setupHint()).toBeNull();
    expect(provider.costTier).toBe("free");
  });

  it("has nothing to discover - verification only", async () => {
    const out = await provider.discoverContacts({} as never);
    expect(out).toEqual([]);
  });

  it("flags a known disposable/throwaway domain as invalid", async () => {
    const result = await provider.verifyEmail("someone@mailinator.com");
    expect(result.status).toBe("invalid");
    expect(result.provider).toBe("free_verify");
    expect(result.detail).toContain("disposable");
  });

  it("flags a malformed address as invalid", async () => {
    const result = await provider.verifyEmail("not-an-email-address");
    expect(result.status).toBe("invalid");
  });

  it("flags a domain with no real mail servers as invalid", async () => {
    const result = await provider.verifyEmail("someone@this-domain-absolutely-does-not-exist-anywhere-xyz987.com");
    expect(result.status).toBe("invalid");
  });

  it("passes a real domain with real mail servers as accept_all - never claims verified without an SMTP probe", async () => {
    const result = await provider.verifyEmail("someone@gmail.com");
    expect(result.status).toBe("accept_all");
    expect(result.provider).toBe("free_verify");
    expect(result.detail).toContain("not confirmed");
  });

  it("never returns 'verified' for any input - that would overstate what a non-SMTP check can confirm", async () => {
    const good = await provider.verifyEmail("someone@gmail.com");
    const bad = await provider.verifyEmail("someone@mailinator.com");
    expect(good.status).not.toBe("verified");
    expect(bad.status).not.toBe("verified");
  });

  it("is case- and whitespace-insensitive", async () => {
    const a = await provider.verifyEmail("  Someone@Gmail.com  ");
    const b = await provider.verifyEmail("someone@gmail.com");
    expect(a.status).toBe(b.status);
  });
});
