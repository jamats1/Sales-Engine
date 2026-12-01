/**
 * AI-expenditure visibility (roadmap P1 #6). Token counts extracted here
 * are real numbers the provider itself reported — never invented. Dollar
 * cost is deliberately NOT computed: KIE.ai is a model marketplace with
 * its own resale markup that isn't documented anywhere this codebase can
 * confirm, and inventing a price-per-token figure would be worse than
 * showing nothing (a confidently wrong number vs. an honestly absent
 * one). Logged rows carry real tokens/calls/feature/brand; cost_cents
 * stays 0 until a provider with confirmed, published pricing needs it.
 */
import { getRepository } from "@/server/db";

export interface TokenUsage {
  inputTokens: number | null;
  outputTokens: number | null;
}

function numberOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** Reads either OpenAI-shaped (prompt_tokens/completion_tokens) or
 *  Anthropic-shaped (input_tokens/output_tokens) usage off a parsed
 *  provider response. Never throws. */
export function extractTokenUsage(json: unknown): TokenUsage {
  if (typeof json !== "object" || json === null) return { inputTokens: null, outputTokens: null };
  const usage = (json as Record<string, unknown>).usage;
  if (typeof usage !== "object" || usage === null) return { inputTokens: null, outputTokens: null };
  const u = usage as Record<string, unknown>;
  const inputTokens = numberOrNull(u.prompt_tokens) ?? numberOrNull(u.input_tokens);
  const outputTokens = numberOrNull(u.completion_tokens) ?? numberOrNull(u.output_tokens);
  return { inputTokens, outputTokens };
}

/** Shared by every AiProvider implementation that makes a real call.
 *  Never throws — a logging failure must never affect the actual AI
 *  call's result. Skipped entirely when the caller didn't pass a
 *  `feature` (logging is opt-in per call, not every caller is wired up
 *  yet). */
export async function recordAiCompletionAttempt(
  provider: string,
  input: { brandId?: string | null; feature?: string },
  status: "success" | "failed",
  usage: TokenUsage,
  durationMs: number,
): Promise<void> {
  if (!input.feature) return;
  try {
    await getRepository().recordProviderAttempt({
      brandId: input.brandId ?? null, companyId: null, provider,
      operation: "ai_completion", status, error: null, calls: 1, costCents: 0,
      results: status === "success" ? 1 : 0, durationMs,
      detail: { feature: input.feature, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens },
    });
  } catch {
    /* logging must never break the actual AI call */
  }
}
