import MailChecker from "mailchecker";
import { validate } from "deep-email-validator";
import type { EmailVerificationResult } from "@/server/db/types";
import type { ContactCandidate, ContactDiscoveryContext, ContactProvider } from "../types";

/**
 * FREE email verification — no API key, no per-check cost. Needs no
 * budget approval and ships enabled by default (see provider_settings
 * seed row `free_verify`).
 *
 * What it actually checks, and what it honestly can't:
 *  - Syntax + a common-typo check ("gmial.com" etc.) via deep-email-validator.
 *  - The domain has real mail servers configured (DNS MX lookup) via the
 *    same package.
 *  - The domain isn't a known disposable/throwaway provider, via
 *    `mailchecker` specifically — NOT deep-email-validator's own bundled
 *    disposable-domain check, which depends on the `disposable-email-domains`
 *    package (last published 2022, maintainer-abandoned per its own
 *    README). mailchecker's list is actively maintained and far larger.
 *  - It does NOT do a live SMTP "would you accept mail for this address"
 *    probe. That technique is unreliable for the biggest providers (Gmail,
 *    Outlook, Yahoo either refuse to answer honestly or always say yes -
 *    "catch-all"), is slow (one live network round-trip per address), and
 *    risks the sending IP getting rate-limited or flagged if done without
 *    careful pacing - a real deliverability risk, which is the opposite of
 *    what this feature exists to prevent. Left off by default; a future
 *    pass could add it, paced and skipping major webmail domains, if
 *    wanted.
 *
 * Because there is no SMTP probe, this can only ever return "invalid"
 * (a real, confirmed problem) or "accept_all" (the domain and syntax look
 * real, but the specific mailbox's existence isn't confirmed) - never
 * "verified", which would overstate what was actually checked.
 */
export class FreeVerifyProvider implements ContactProvider {
  readonly name = "free_verify";
  readonly label = "Free email verification (MX + disposable check)";
  readonly costTier = "free" as const;

  isConfigured(): boolean {
    return true;
  }

  setupHint(): string | null {
    return null;
  }

  /** Verification-only provider - nothing to discover. */
  async discoverContacts(_ctx: ContactDiscoveryContext): Promise<ContactCandidate[]> {
    return [];
  }

  async verifyEmail(email: string): Promise<EmailVerificationResult> {
    const normalized = email.trim().toLowerCase();
    if (!MailChecker.isValid(normalized)) {
      return { status: "invalid", provider: this.name, detail: "disposable, throwaway, or malformed address" };
    }
    const result = await validate({
      email: normalized,
      validateRegex: true,
      validateMx: true,
      validateTypo: true,
      validateDisposable: false, // mailchecker above already covers this, with a fresher list
      validateSMTP: false, // see class doc comment - off by default, deliberately
    });
    if (!result.valid) {
      return {
        status: "invalid", provider: this.name,
        detail: result.reason ? `failed ${result.reason} check` : "failed validation",
      };
    }
    return {
      status: "accept_all", provider: this.name,
      detail: "syntax, typo and mail-server checks passed; mailbox existence not confirmed (no live SMTP probe)",
    };
  }
}
