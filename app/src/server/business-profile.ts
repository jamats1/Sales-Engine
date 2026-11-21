import { z } from "zod";
import { businessIntelligenceResultSchema } from "@/server/ai/business-intelligence";

/**
 * Multi-business architecture (AI Sales).
 *
 * A "business" is a brands row. Everything intelligence-related stays scoped
 * per business through the existing brand_id keys — scoring included
 * (brand_companies is keyed (brand_id, company_id), so the same global
 * company is evaluated independently for every business and scores are
 * never reused across businesses).
 *
 * business_profile (migration 0012, additive JSONB/TEXT) holds the extended,
 * administrator-managed business identity. Every field is optional: the
 * profile describes the business but never gates core behaviour, and the
 * scoring inputs that already exist (targetConfig / scoringConfig) remain
 * the machine-readable scoring contract.
 */

export const BUSINESS_MODELS = [
  "manufacturer",
  "distributor",
  "wholesaler",
  "retailer",
  "importer_exporter",
  "sourcing_agent",
  "reseller",
  "service_provider",
  "marketplace",
  "other",
] as const;

export type BusinessModel = (typeof BUSINESS_MODELS)[number];

const stringList = z.array(z.string().trim().min(1)).default([]);

/** Persisted result of one "Analyze Business with AI" run. `result: null`
 *  means the page was reachable but no AI provider is configured (or the
 *  AI step failed) — distinct from `fetchOk: false` (the site itself
 *  couldn't be reached). Both cases must let onboarding continue manually. */
export const storedBusinessAnalysisSchema = z.object({
  analyzedAt: z.string(),
  sourceUrl: z.string(),
  providerName: z.string(),
  fetchOk: z.boolean(),
  fetchError: z.string().nullable(),
  result: businessIntelligenceResultSchema.nullable(),
});
export type StoredBusinessAnalysis = z.infer<typeof storedBusinessAnalysisSchema>;

export const businessProfileSchema = z.object({
  /** Business model per BUSINESS_MODELS (free-form preserved for "other"). */
  businessModel: z.string().trim().optional(),
  description: z.string().trim().optional(),
  logoUrl: z.string().url().optional().or(z.literal("")),
  /** Products and services offered. */
  products: stringList,
  services: stringList,
  targetCountries: stringList,
  targetMarkets: stringList,
  targetCustomerCategories: stringList,
  idealCustomerProfiles: stringList,
  buyerPersonas: stringList,
  industries: stringList,
  productSpecifications: z.string().trim().optional(),
  targetPrices: z
    .array(
      z.object({
        label: z.string().trim(),
        amount: z.number().optional(),
        currency: z.string().trim().optional(),
      }),
    )
    .default([]),
  preferredManufacturers: stringList,
  preferredSuppliers: stringList,
  competitors: stringList,
  excludedMarkets: stringList,
  excludedSectors: stringList,
  regulatoryNotes: z.string().trim().optional(),
  commercialObjectives: z.string().trim().optional(),
  /** Last "Analyze Business with AI" run, if any. Overwritten on each re-run;
   *  never read by scoring. Optional/nullable so existing profiles (which
   *  predate this field) round-trip unchanged. */
  aiAnalysis: storedBusinessAnalysisSchema.nullable().optional(),
});

export type BusinessProfile = z.infer<typeof businessProfileSchema>;

export const emptyBusinessProfile: BusinessProfile = businessProfileSchema.parse({});

/** URL/dNS-safe slug from a business name; empty when nothing usable remains. */
export function slugifyBusinessName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // combining diacritics U+0300–U+036F
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}
