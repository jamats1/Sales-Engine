/**
 * AI provider abstraction for evidence extraction (PRD §9).
 * AI may ONLY extract claims supported by retrieved page content; every
 * claim must carry the verbatim excerpt it came from. No invention.
 */

export interface AiExtractedClaim {
  claimType: "industry" | "description" | "buyer_type" | "buying_signal" | "country";
  claimText: string;
  /** Verbatim excerpt from the page supporting the claim (required). */
  excerpt: string;
  confidence: number; // 0–100
}

export interface AiExtractInput {
  url: string;
  pageTitle: string | null;
  pageText: string; // already-truncated text content
  companyName: string;
  /** For AI-expenditure tracking (roadmap P1 #6) — optional, logging-only. */
  brandId?: string | null;
}

export interface AiProvider {
  readonly name: string;
  isConfigured(): boolean;
  setupHint(): string | null;
  extractClaims(input: AiExtractInput): Promise<AiExtractedClaim[]>;
  /**
   * General completion call (used by the email module for personalization
   * and reply classification). Returns null when the provider is not
   * configured or does not support chat completions (e.g. "none") — callers
   * must handle null deterministically.
   *
   * `fast`: hint to use the provider's cheaper/quicker model (when it
   * distinguishes one) for low-stakes calls like classification. Providers
   * that only have one model ignore this.
   */
  /**
   * `brandId`/`feature`: optional, logging-only (roadmap P1 #6 — AI
   * expenditure visibility). When `feature` is given, implementations
   * that can read real token usage off their own response record it via
   * `repo.recordProviderAttempt` (operation "ai_completion"); omitting
   * it just skips logging, it never changes the call's behavior.
   */
  complete(input: { system: string; user: string; json?: boolean; fast?: boolean; brandId?: string | null; feature?: string }): Promise<string | null>;
}
