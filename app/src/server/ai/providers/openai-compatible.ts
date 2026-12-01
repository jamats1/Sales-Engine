import type { AiExtractedClaim, AiExtractInput, AiProvider } from "../types";
import { extractClaimsViaCompletion } from "../shared";
import { extractTokenUsage, recordAiCompletionAttempt } from "../usage";

/**
 * Shared adapter for OpenAI-compatible chat APIs (Moonshot/Kimi, DeepSeek).
 * Strict JSON output, validated with zod; claims without a verbatim excerpt
 * found in the page text are dropped (anti-fabrication guard, in ../shared).
 */

export class OpenAiCompatibleProvider implements AiProvider {
  constructor(
    public readonly name: "kimi" | "deepseek",
    private readonly apiKey: string | undefined,
    private readonly baseUrl: string,
    private readonly model: string,
  ) {}

  isConfigured(): boolean {
    return !!this.apiKey;
  }

  setupHint(): string | null {
    if (this.isConfigured()) return null;
    return this.name === "kimi"
      ? "Set MOONSHOT_API_KEY and AI_PROVIDER=kimi to enable Kimi extraction."
      : "Set DEEPSEEK_API_KEY and AI_PROVIDER=deepseek to enable DeepSeek extraction.";
  }

  async extractClaims(input: AiExtractInput): Promise<AiExtractedClaim[]> {
    if (!this.apiKey) throw new Error(this.setupHint() ?? "AI provider not configured");
    return extractClaimsViaCompletion(
      (args) => this.complete({ ...args, brandId: input.brandId, feature: "research_extraction" }),
      input,
    );
  }

  async complete(input: { system: string; user: string; json?: boolean; brandId?: string | null; feature?: string }): Promise<string | null> {
    if (!this.apiKey) return null;
    const start = Date.now();
    try {
      const res = await fetch(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify({
          model: this.model,
          temperature: 0,
          ...(input.json ? { response_format: { type: "json_object" } } : {}),
          messages: [
            { role: "system", content: input.system },
            { role: "user", content: input.user },
          ],
        }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(`${this.name} API HTTP ${res.status}: ${body.slice(0, 200)}`);
      }
      const json = await res.json();
      void recordAiCompletionAttempt(this.name, input, "success", extractTokenUsage(json), Date.now() - start);
      return (json?.choices?.[0]?.message?.content ?? null) as string | null;
    } catch (err) {
      void recordAiCompletionAttempt(this.name, input, "failed", { inputTokens: null, outputTokens: null }, Date.now() - start);
      throw err;
    }
  }
}
