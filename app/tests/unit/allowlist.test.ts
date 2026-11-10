import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  getAuthorizedEmails,
  isAllowlistActive,
  isAuthorizedEmail,
  normalizeEmail,
} from "@/server/auth/allowlist";
import { resetEnvCache } from "@/env";

describe("email allowlist (private access)", () => {
  beforeEach(() => {
    delete process.env.AUTHORIZED_EMAILS;
    resetEnvCache();
  });
  afterEach(() => {
    delete process.env.AUTHORIZED_EMAILS;
    resetEnvCache();
  });

  it("is inactive (open mode) when AUTHORIZED_EMAILS is unset", () => {
    expect(isAllowlistActive()).toBe(false);
    expect(isAuthorizedEmail("anyone@example.com")).toBe(true);
  });

  it("is inactive when AUTHORIZED_EMAILS is empty or whitespace", () => {
    process.env.AUTHORIZED_EMAILS = "   ";
    resetEnvCache();
    expect(isAllowlistActive()).toBe(false);
    expect(isAuthorizedEmail("anyone@example.com")).toBe(true);
  });

  it("normalizes entries: trim + lowercase, comma/semicolon/space/newline separated", () => {
    process.env.AUTHORIZED_EMAILS =
      "  Jama@SoleyB2B.COM ;\tAMBER@huanda.shop\njamatab77@gmail.com ,,";
    resetEnvCache();
    expect(getAuthorizedEmails().size).toBe(3);
    expect(isAuthorizedEmail("jama@soleyb2b.com")).toBe(true);
    expect(isAuthorizedEmail("  amber@HUANDA.shop ")).toBe(true);
    expect(isAuthorizedEmail("jamatab77@gmail.com")).toBe(true);
  });

  it("rejects non-allowlisted emails when active", () => {
    process.env.AUTHORIZED_EMAILS =
      "jama@soleyb2b.com,amber@huanda.shop,jamatab77@gmail.com";
    resetEnvCache();
    expect(isAuthorizedEmail("intruder@example.com")).toBe(false);
    expect(isAuthorizedEmail("admin@salesengine.local")).toBe(false);
  });

  it("normalizeEmail matches allowlist normalization exactly", () => {
    expect(normalizeEmail("  AMBER@Huanda.Shop\t")).toBe("amber@huanda.shop");
  });
});
