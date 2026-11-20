import type { AiExtractedClaim, AiExtractInput, AiProvider } from "../types";

/**
 * Wraps a primary provider with a configured fallback. On primary failure
 * (throw) or a configured-but-empty primary, falls over to the fallback
 * provider — never fabricates a result and never reports a failed call as
 * successful; both providers' own honest-degradation behaviour (null / [])
 * is preserved when neither is configured or both fail.
 */
export class FallbackAiProvider implements AiProvider {
  readonly name: string;

  constructor(
    private readonly primary: AiProvider,
    private readonly fallback: AiProvider,
  ) {
    this.name = `${primary.name}(fallback:${fallback.name})`;
  }

  isConfigured(): boolean {
    return this.primary.isConfigured() || this.fallback.isConfigured();
  }

  setupHint(): string | null {
    return this.primary.isConfigured() ? null : this.primary.setupHint();
  }

  async extractClaims(input: AiExtractInput): Promise<AiExtractedClaim[]> {
    if (this.primary.isConfigured()) {
      try {
        return await this.primary.extractClaims(input);
      } catch (err) {
        console.error(`[ai] ${this.primary.name} extractClaims failed, falling back to ${this.fallback.name}:`, err);
      }
    }
    if (this.fallback.isConfigured()) return this.fallback.extractClaims(input);
    return [];
  }

  async complete(input: { system: string; user: string; json?: boolean; fast?: boolean }): Promise<string | null> {
    if (this.primary.isConfigured()) {
      try {
        const result = await this.primary.complete(input);
        if (result != null) return result;
      } catch (err) {
        console.error(`[ai] ${this.primary.name} complete failed, falling back to ${this.fallback.name}:`, err);
      }
    }
    if (this.fallback.isConfigured()) return this.fallback.complete(input);
    return null;
  }
}
