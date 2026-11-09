/**
 * Assessment service (Phase F Block 2).
 *
 * Orchestrates the deterministic relevance matcher + eligibility engine over
 * one (or all) registration opportunities and persists results through the
 * repository:
 *
 *  - Relevance rows are written for BOTH brands — an opportunity may be
 *    relevant to both, one, or neither (null relevance recorded explicitly).
 *  - A registration application (tracking only — never auto-submitted) is
 *    created/refreshed only for brands the opportunity is relevant to.
 *  - Human review decisions are preserved by the repository drivers
 *    (select-then-write upserts, Phase E FIX-1 pattern): relevance status and
 *    application status/humanDecisionAt survive every recalculation.
 *
 * No paid APIs, no AI calls, no email — pure deterministic computation.
 */

import type { Repository } from "@/server/db/types";
import type {
  SupplierRegistrationOpportunity,
  SupplierRegistrationBrandRelevance,
  SupplierRegistrationApplication,
} from "@/server/db/types";
import { getCountryEntry } from "./country-registry";
import { getRegistrationProfile } from "./brand-profiles";
import { matchRegistrationOpportunity, type RegistrationMatch } from "./relevance";
import { assessEligibility, type EligibilityResult } from "./eligibility";

export interface BrandAssessment {
  brandId: string;
  brandSlug: string;
  match: RegistrationMatch;
  relevanceRecord: SupplierRegistrationBrandRelevance;
  /** null when the opportunity is not relevant to this brand. */
  eligibility: EligibilityResult | null;
  application: SupplierRegistrationApplication | null;
}

export interface AssessmentSummary {
  opportunityId: string;
  institution: string;
  countryCode: string;
  results: BrandAssessment[];
}

/** Assess one opportunity for all brands and persist (decisions preserved). */
export async function assessRegistrationOpportunity(
  repo: Repository,
  opportunity: SupplierRegistrationOpportunity,
  opts?: { satisfiedRequirementsByBrand?: Record<string, string[]> },
): Promise<AssessmentSummary> {
  const country = getCountryEntry(opportunity.countryCode);
  if (!country) {
    throw new Error(`Invalid ISO-3166 country code on opportunity ${opportunity.id}: ${opportunity.countryCode}`);
  }
  const brands = await repo.listBrands();
  const requirements = await repo.getRegistrationRequirements(opportunity.id);
  const results: BrandAssessment[] = [];

  for (const brand of brands) {
    if (!brand.active) continue;
    const profile = getRegistrationProfile(brand.slug);
    if (!profile) continue; // unknown brand — never guess relevance

    const match = matchRegistrationOpportunity(opportunity, profile);
    const relevanceRecord = await repo.upsertRegistrationRelevance({
      opportunityId: opportunity.id,
      brandId: brand.id,
      matchedCategories: match.matchedCategories,
      relevance: match.relevance,
      explanation: match.explanation,
      status: "new", // preserved by the driver when a human already decided
    });

    let eligibility: EligibilityResult | null = null;
    let application: SupplierRegistrationApplication | null = null;
    if (match.relevance !== null) {
      eligibility = assessEligibility({
        opportunity, requirements, country, brand: profile,
        satisfiedRequirements: opts?.satisfiedRequirementsByBrand?.[brand.slug] ?? [],
      });
      application = (
        await repo.upsertRegistrationApplication({
          brandId: brand.id,
          opportunityId: opportunity.id,
          status: "researching", // preserved by the driver once a human advanced it
          eligibilityStatus: eligibility.status,
          missingRequirements: eligibility.missingRequirements,
          blockingRequirements: eligibility.blockingRequirements,
          nextAction: eligibility.nextAction,
          humanDecisionAt: null, // never clears an existing human decision
        })
      ).application;
    }

    results.push({
      brandId: brand.id, brandSlug: brand.slug,
      match, relevanceRecord, eligibility, application,
    });
  }

  return {
    opportunityId: opportunity.id,
    institution: opportunity.institution,
    countryCode: opportunity.countryCode,
    results,
  };
}

/** Assess every stored opportunity (optionally bounded). Returns summaries. */
export async function assessAllRegistrationOpportunities(
  repo: Repository,
  opts?: { limit?: number; offset?: number },
): Promise<{ assessed: number; summaries: AssessmentSummary[] }> {
  const { items } = await repo.listRegistrationOpportunities({
    limit: opts?.limit ?? 500, offset: opts?.offset ?? 0,
  });
  const summaries: AssessmentSummary[] = [];
  for (const item of items) {
    summaries.push(await assessRegistrationOpportunity(repo, item));
  }
  return { assessed: summaries.length, summaries };
}
