import { z } from "zod";
import type { AiExtractedClaim, AiExtractInput, AiProvider } from "../types";

/**
 * Shared adapter for OpenAI-compatible chat APIs (Moonshot/Kimi, DeepSeek).
 * Strict JSON output, validated with zod; claims without a verbatim excerpt
 * found in the page text are dropped (anti-fabrication guard).
 */

const claimSchema = z.object({
  claims: z.array(
    z.object({
      claim_type: z.enum(["industry", "description", "buyer_type", "buying_signal", "country"]),
      claim_text: z.string().min(3).max(500),
      excerpt: z.string().min(5).max(600),
      confidence: z.number().min(0).max(100),
    }),
  ),
});

const SYSTEM_PROMPT = `You extract company facts from a web page for B2B prospect research.
Rules:
- ONLY report facts explicitly stated in the provided page text.
- Every claim MUST include a verbatim excerpt copied from the page text.
- If a fact is not stated, omit it. Never guess or infer beyond the text.
- Return strict JSON: {"claims":[{"claim_type":"industry|description|buyer_type|buying_signal|country","claim_text":"...","excerpt":"...","confidence":0-100}]}
- claim_type "country": the country where the company is based (ISO alpha-2 if stated, else full name).
- claim_type "buying_signal": only explicit signals (e.g. seeking suppliers, expanding, tendering). Most pages have none — that is fine.`;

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
    const user = `Company: ${input.companyName}\nURL: ${input.url}\nTitle: ${input.pageTitle ?? "unknown"}\n\nPage text:\n${input.pageText.slice(0, 6000)}`;
    const content = await this.complete({ system: SYSTEM_PROMPT, user, json: true });
    if (content == null) return [];
    let parsed: z.infer<typeof claimSchema>;
    try {
      parsed = claimSchema.parse(JSON.parse(content));
    } catch {
      return []; // malformed AI output → no claims, never crash the pipeline
    }
    const pageLower = input.pageText.toLowerCase();
    return parsed.claims
      .filter((c) => pageLower.includes(c.excerpt.toLowerCase().slice(0, 60))) // excerpt must exist in source
      .map((c) => ({
        claimType: c.claim_type,
        claimText: c.claim_text,
        excerpt: c.excerpt,
        confidence: Math.round(c.confidence),
      } satisfies AiExtractedClaim));
  }

  async complete(input: { system: string; user: string; json?: boolean }): Promise<string | null> {
    if (!this.apiKey) return null;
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
    return (json?.choices?.[0]?.message?.content ?? null) as string | null;
  }
}
