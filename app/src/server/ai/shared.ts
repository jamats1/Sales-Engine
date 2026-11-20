import { z } from "zod";
import type { AiExtractedClaim, AiExtractInput } from "./types";

/**
 * Shared across every AI provider adapter so the anti-fabrication rules and
 * validation are identical regardless of which model answers (PRD §9).
 */
export const CLAIM_EXTRACTION_SYSTEM_PROMPT = `You extract company facts from a web page for B2B prospect research.
Rules:
- ONLY report facts explicitly stated in the provided page text.
- Every claim MUST include a verbatim excerpt copied from the page text.
- If a fact is not stated, omit it. Never guess or infer beyond the text.
- Return strict JSON: {"claims":[{"claim_type":"industry|description|buyer_type|buying_signal|country","claim_text":"...","excerpt":"...","confidence":0-100}]}
- claim_type "country": the country where the company is based (ISO alpha-2 if stated, else full name).
- claim_type "buying_signal": only explicit signals (e.g. seeking suppliers, expanding, tendering). Most pages have none — that is fine.`;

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

export function buildClaimExtractionUserPrompt(input: AiExtractInput): string {
  return `Company: ${input.companyName}\nURL: ${input.url}\nTitle: ${input.pageTitle ?? "unknown"}\n\nPage text:\n${input.pageText.slice(0, 6000)}`;
}

/**
 * Runs claim extraction against any provider's `complete()` and applies the
 * shared anti-fabrication guard: claims without a verbatim excerpt found in
 * the source page text are dropped. Malformed AI output never crashes the
 * pipeline — it degrades to no claims, same as an unconfigured provider.
 */
export async function extractClaimsViaCompletion(
  complete: (input: { system: string; user: string; json?: boolean }) => Promise<string | null>,
  input: AiExtractInput,
): Promise<AiExtractedClaim[]> {
  const user = buildClaimExtractionUserPrompt(input);
  const content = await complete({ system: CLAIM_EXTRACTION_SYSTEM_PROMPT, user, json: true });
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
