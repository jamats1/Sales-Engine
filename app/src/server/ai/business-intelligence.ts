import { z } from "zod";

/**
 * "Analyze Business with AI" — reads a business's OWN website (not a
 * prospect's) and produces a reviewable business-intelligence summary for
 * the admin onboarding that business. Mirrors shared.ts's claim-extraction
 * shape: a bound complete() + input in, a parsed result or null out, never
 * throws, never fabricates.
 *
 * foundFacts are gated the same way extractClaimsViaCompletion gates
 * claims: a fact is only labeled "found on the page" if its excerpt is
 * actually present in the fetched text. recommendedProfile/recommendedSegments
 * are clearly-labeled AI suggestions for a human to review, not facts.
 */

// Must match BUSINESS_MODELS in business-profile.ts exactly (kept as a
// literal copy, not an import, to avoid a business-profile.ts <->
// business-intelligence.ts circular import - business-profile.ts already
// imports this file's schema).
const BUSINESS_MODEL_VALUES = [
  "manufacturer", "distributor", "wholesaler", "retailer", "importer_exporter",
  "sourcing_agent", "reseller", "service_provider", "marketplace", "other",
] as const;

export const BUSINESS_INTELLIGENCE_SYSTEM_PROMPT = `You help configure a B2B sales intelligence tool by reading a business's own website on the business's own behalf.
Rules:
- "foundFacts": ONLY facts explicitly stated on the page. Each fact MUST include a verbatim excerpt copied from the page text. If nothing relevant is stated for a field, omit it.
- "recommendedProfile" and "recommendedSegments": your own informed suggestions for configuring this business's targeting. These may be reasonable inferences from the page's stated business type and offering, but never invent specific prices, certifications, specifications, or named customers that are not plausible generalizations of what the page actually describes.
- recommendedProfile.businessModel MUST be exactly one of: ${BUSINESS_MODEL_VALUES.join(", ")}. Pick the closest fit, or "other".
- These are starting-point suggestions for a human admin to review and edit before saving — not final data. Stay generic where the page gives no detail; prefer an empty list over a guessed one.
- Return strict JSON only, matching the schema below. No markdown fences, no commentary.
- If the page text gives you nothing usable, return foundFacts: [], recommendedSegments: [], and empty-but-present arrays/strings elsewhere.
Schema:
{"foundFacts":[{"field":"businessModel|description|products|services|industries|targetCountries|competitors","value":"...","excerpt":"verbatim text from the page"}],
"recommendedProfile":{"businessModel":"one of the exact values listed above","description":"...","industries":["..."],"products":["..."],"services":["..."],"targetCountries":["..."],"competitors":["..."]},
"recommendedSegments":[{"name":"...","description":"...","countries":["ISO2"],"industries":["..."],"subIndustries":["..."],"companyTypes":["..."],"companySizes":["..."],"buyerProfiles":["..."],"productCategories":["..."],"exclusionCriteria":["..."],"rationale":"one sentence: why this segment"}],
"summary":"2-3 plain-English sentences describing this business for the admin reviewing this analysis."}`;

const foundFactSchema = z.object({
  field: z.enum(["businessModel", "description", "products", "services", "industries", "targetCountries", "competitors"]),
  value: z.string().trim().min(1).max(500),
  excerpt: z.string().trim().min(3).max(600),
});

const strList = (max: number, itemMax: number) => z.array(z.string().trim().min(1).max(itemMax)).max(max).default([]);

const recommendedSegmentSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).default(""),
  countries: strList(20, 5),
  industries: strList(20, 80),
  subIndustries: strList(20, 80),
  companyTypes: strList(20, 80),
  companySizes: strList(10, 80),
  buyerProfiles: strList(20, 80),
  productCategories: strList(20, 80),
  exclusionCriteria: strList(20, 80),
  rationale: z.string().trim().max(400).default(""),
});

export const businessIntelligenceResultSchema = z.object({
  foundFacts: z.array(foundFactSchema).max(30).default([]),
  recommendedProfile: z.object({
    // Tolerant on purpose: a model that ignores the instruction and returns
    // free text (or a too-long value) must never fail the whole analysis -
    // coerce anything unrecognized to "other" rather than dropping a
    // otherwise-good result over one field. Real bug this caught: the model
    // returned a full sentence here once, which a strict max-length string
    // schema rejected outright, silently discarding a good analysis.
    businessModel: z
      .string()
      .trim()
      .optional()
      .transform((v) => (!v ? undefined : (BUSINESS_MODEL_VALUES as readonly string[]).includes(v) ? v : "other")),
    description: z.string().trim().max(1000).optional(),
    industries: strList(20, 80),
    products: strList(20, 120),
    services: strList(20, 120),
    targetCountries: strList(20, 60),
    competitors: strList(10, 120),
  }),
  recommendedSegments: z.array(recommendedSegmentSchema).max(5).default([]),
  summary: z.string().trim().max(800).default(""),
});

export type BusinessIntelligenceResult = z.infer<typeof businessIntelligenceResultSchema>;
export type RecommendedSegment = BusinessIntelligenceResult["recommendedSegments"][number];

export interface BusinessIntelligenceInput {
  url: string;
  pageTitle: string | null;
  pageText: string;
  businessName: string;
}

export function buildBusinessIntelligenceUserPrompt(input: BusinessIntelligenceInput): string {
  return `Business name: ${input.businessName}\nWebsite: ${input.url}\nPage title: ${input.pageTitle ?? "unknown"}\n\nPage text:\n${input.pageText.slice(0, 6000)}`;
}

export async function analyzeBusinessWebsiteViaCompletion(
  complete: (input: { system: string; user: string; json?: boolean; fast?: boolean }) => Promise<string | null>,
  input: BusinessIntelligenceInput,
): Promise<BusinessIntelligenceResult | null> {
  const user = buildBusinessIntelligenceUserPrompt(input);
  const content = await complete({ system: BUSINESS_INTELLIGENCE_SYSTEM_PROMPT, user, json: true });
  if (content == null) return null;
  let parsed: BusinessIntelligenceResult;
  try {
    parsed = businessIntelligenceResultSchema.parse(JSON.parse(content));
  } catch {
    return null;
  }
  const pageLower = input.pageText.toLowerCase();
  parsed.foundFacts = parsed.foundFacts.filter((f) => pageLower.includes(f.excerpt.toLowerCase().slice(0, 60)));
  return parsed;
}
