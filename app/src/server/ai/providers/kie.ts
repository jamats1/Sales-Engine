import type { AiExtractedClaim, AiExtractInput, AiProvider } from "../types";
import { extractClaimsViaCompletion } from "../shared";
import { extractTokenUsage, recordAiCompletionAttempt } from "../usage";

/**
 * KIE.ai adapter. KIE is a model marketplace, not one API shape — verified
 * live against https://api.kie.ai (Nov 2026):
 *
 * - Claude models (id starts with "claude"): Anthropic Messages format at
 *   POST {baseUrl}/claude/v1/messages — body uses "system"/"messages", reply
 *   text is in `content[].text`. No native json_object mode; strict JSON is
 *   enforced by the shared prompts only (same as every other provider here).
 * - Every other model: OpenAI chat-completions format at a model-specific
 *   path, POST {baseUrl}/{model}/v1/chat/completions (confirmed working for
 *   gpt-5-2 and the gemini-*-openai family). `response_format:
 *   {type:"json_object"}` is honoured by the gemini-*-openai family but is
 *   NOT reliable on the gpt-5-2 family (live-tested: it returned a garbled
 *   non-JSON string instead of an error) — do not default KIE_*_MODEL to a
 *   gpt-* id for JSON-producing calls.
 *
 * KIE sometimes answers a logical failure with HTTP 200 and a
 * {"code":<not 200>,"msg":"..."} body (confirmed live for an unknown model
 * id) instead of a non-2xx status — parseKieJson() checks `code` for this,
 * so a disguised failure is never mistaken for a successful completion.
 */

const MAX_TOKENS = 2048;
const TIMEOUT_MS = 30_000;

/** Union of KIE's Anthropic-style and OpenAI-style success/error shapes. */
interface KieJsonResponse {
  code?: number;
  msg?: string;
  error?: { message?: string };
  type?: string;
  content?: Array<{ type: string; text?: string }>;
  choices?: Array<{ message?: { content?: string | null } }>;
  usage?: unknown;
}

function stripJsonFences(text: string): string {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced?.[1] ? fenced[1].trim() : trimmed;
}

export class KieProvider implements AiProvider {
  readonly name = "kie" as const;

  constructor(
    private readonly apiKey: string | undefined,
    private readonly baseUrl: string,
    private readonly primaryModel: string,
    private readonly fastModel: string,
  ) {}

  isConfigured(): boolean {
    return !!this.apiKey;
  }

  setupHint(): string | null {
    if (this.isConfigured()) return null;
    return "Set KIE_API_KEY (and AI_PROVIDER=kie, KIE_PROVIDER_ENABLED=true) to enable KIE.ai extraction and generation.";
  }

  async extractClaims(input: AiExtractInput): Promise<AiExtractedClaim[]> {
    if (!this.apiKey) throw new Error(this.setupHint() ?? "AI provider not configured");
    // Extraction is simple pattern-matching work — use the fast model.
    return extractClaimsViaCompletion(
      (args) => this.completeWithModel(this.fastModel, { ...args, brandId: input.brandId, feature: "research_extraction" }),
      input,
    );
  }

  async complete(input: { system: string; user: string; json?: boolean; fast?: boolean; brandId?: string | null; feature?: string }): Promise<string | null> {
    if (!this.apiKey) return null;
    const model = input.fast ? this.fastModel : this.primaryModel;
    return this.completeWithModel(model, input);
  }

  private async completeWithModel(
    model: string,
    input: { system: string; user: string; json?: boolean; brandId?: string | null; feature?: string },
  ): Promise<string | null> {
    const start = Date.now();
    try {
      const { text, usage } = model.startsWith("claude")
        ? await this.callClaudeMessages(model, input.system, input.user)
        : await this.callOpenAiCompatibleChat(model, input.system, input.user, input.json);
      void recordAiCompletionAttempt(this.name, input, "success", usage, Date.now() - start);
      return text == null ? null : stripJsonFences(text);
    } catch (err) {
      void recordAiCompletionAttempt(this.name, input, "failed", { inputTokens: null, outputTokens: null }, Date.now() - start);
      throw err;
    }
  }

  private async callClaudeMessages(model: string, system: string, user: string): Promise<{ text: string | null; usage: { inputTokens: number | null; outputTokens: number | null } }> {
    const res = await fetch(`${this.baseUrl}/claude/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({
        model,
        max_tokens: MAX_TOKENS,
        temperature: 0, // verbatim-excerpt extraction and strict JSON need low variance
        system,
        messages: [{ role: "user", content: user }],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const json = await this.parseKieJson(res, "kie-claude");
    const blocks = json.content ?? [];
    const text = blocks.filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
    return { text: text || null, usage: extractTokenUsage(json) };
  }

  private async callOpenAiCompatibleChat(
    model: string,
    system: string,
    user: string,
    json?: boolean,
  ): Promise<{ text: string | null; usage: { inputTokens: number | null; outputTokens: number | null } }> {
    const res = await fetch(`${this.baseUrl}/${model}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({
        model,
        temperature: 0,
        ...(json ? { response_format: { type: "json_object" } } : {}),
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const parsed = await this.parseKieJson(res, "kie");
    return { text: parsed.choices?.[0]?.message?.content ?? null, usage: extractTokenUsage(parsed) };
  }

  /** Throws on both transport failure and KIE's "200 OK but logically failed" shape. */
  private async parseKieJson(res: Response, label: string): Promise<KieJsonResponse> {
    const body = await res.text();
    if (!res.ok) {
      throw new Error(`${label} API HTTP ${res.status}: ${body.slice(0, 200)}`);
    }
    let json: KieJsonResponse;
    try {
      json = JSON.parse(body) as KieJsonResponse;
    } catch {
      throw new Error(`${label} API returned non-JSON response: ${body.slice(0, 200)}`);
    }
    if (typeof json.code === "number" && json.code !== 200) {
      throw new Error(`${label} API error ${json.code}: ${json.msg ?? "unknown error"}`);
    }
    if (json.type === "error" || json.error) {
      throw new Error(`${label} API error: ${json.error?.message ?? "unknown error"}`);
    }
    return json;
  }
}
