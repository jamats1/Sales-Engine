/**
 * Corporate vendor-registration programmes (Stage 3c, design v2 §13).
 *
 * Corporate and mining-house supplier onboarding (vendor portals,
 * procurement pages, CSV/manual research) lives in the SAME Phase F
 * assessment pipeline as government registration — jurisdiction
 * 'corporate' — so the eligibility engine, brand relevance and
 * human-gated applications work identically.
 *
 * Guarantees:
 *  - No fabricated programmes: a verified record still requires official
 *    evidence (source + last_checked_at) — the existing DB CHECK.
 *  - Assessment reruns preserve human review decisions (driver semantics).
 *  - Conversion into the commercial pipeline uses the
 *    'vendor_registration' origin and only happens for brands whose
 *    relevance was accepted by a human.
 *  - $0 spend, no providers, no email.
 */

import type {
  Brand, CommercialOpportunity, Company, RegistrationRegion, Repository,
  SupplierRegistrationOpportunity,
} from "@/server/db/types";
import { assessRegistrationOpportunity, type AssessmentSummary } from "./assess";
import { createManualOpportunity, PipelineError } from "@/server/pipeline/opportunities";
import { normalizeCompanyName } from "@/server/normalize/name";

export interface CorporateProgrammeInput {
  /** Corporate institution name, e.g. "Anglo American Supplier Portal". */
  institution: string;
  /** ISO-3166 alpha-2 of the programme's jurisdiction ('XX' = multilateral). */
  countryCode: string;
  region?: RegistrationRegion | null;
  portalName?: string | null;
  registrationUrl?: string | null;
  instructionsUrl?: string | null;
  /** '' = general / uncategorized. */
  supplierCategory?: string;
  commodityCodes?: string[];
  /** Official evidence — required before anything can be 'verified'. */
  sourceId?: string | null;
  lastCheckedAt?: string | null;
}

/** Register (or refresh) a corporate vendor programme and run the Phase F
 *  assessment for both brands. Human decisions are preserved on reruns. */
export async function registerCorporateProgramme(
  repo: Repository,
  input: CorporateProgrammeInput,
): Promise<{
  opportunity: SupplierRegistrationOpportunity;
  created: boolean;
  assessment: AssessmentSummary;
}> {
  const verified = !!(input.sourceId && input.lastCheckedAt);
  const { opportunity, created } = await repo.upsertRegistrationOpportunity({
    countryCode: input.countryCode.toUpperCase(),
    region: input.region ?? null,
    jurisdiction: "corporate",
    institution: input.institution,
    portalName: input.portalName ?? null,
    registrationUrl: input.registrationUrl ?? null,
    instructionsUrl: input.instructionsUrl ?? null,
    supplierCategory: input.supplierCategory ?? "",
    commodityCodes: input.commodityCodes ?? [],
    eligibilityClass: "unknown",        // research assigns this — never guessed
    acceptedSupplierCountries: null,
    localIncorporationRequired: null,
    localRepresentativeRequired: null,
    localTaxRegistrationRequired: null,
    internationalBankAccepted: null,
    localLanguageRequired: null,
    requiredCertifications: [],
    registrationFeeAmount: null,
    registrationFeeCurrency: null,
    registrationDuration: null,
    renewalNotes: null,
    registrationModel: "unavailable",   // research assigns this — never guessed
    opensAt: null,
    closesAt: null,
    sourceId: input.sourceId ?? null,
    verificationStatus: verified ? "verified" : "needs_verification",
    lastCheckedAt: input.lastCheckedAt ?? null,
  });
  const assessment = await assessRegistrationOpportunity(repo, opportunity);
  return { opportunity, created, assessment };
}

/** Convert an accepted corporate programme into a commercial pipeline
 *  opportunity (origin 'vendor_registration'). Requires:
 *   - the programme exists with jurisdiction 'corporate'
 *   - the brand's relevance row was human-ACCEPTED (never auto-converted)
 *  The corporate institution becomes the buyer company (role evidence
 *  preserved via the programme's source). */
export async function convertProgrammeToPipeline(
  repo: Repository,
  brand: Brand,
  registrationOpportunityId: string,
  opts?: { actorId?: string | null; nextAction?: string | null },
): Promise<{ opportunity: CommercialOpportunity; buyer: Company }> {
  const { items } = await repo.listRegistrationOpportunities({
    brandId: brand.id, limit: 500, offset: 0,
  });
  const row = items.find((i) => i.id === registrationOpportunityId);
  if (!row) throw new PipelineError("registration opportunity not found");
  if (row.jurisdiction !== "corporate") {
    throw new PipelineError("only corporate programmes convert via this path");
  }
  if (row.relevance?.status !== "accepted") {
    throw new PipelineError(
      "brand relevance must be human-accepted before pipeline conversion",
    );
  }

  // Buyer: the corporate institution itself (dedupe by canonical name+country).
  const canonical = normalizeCompanyName(row.institution);
  let buyer = canonical
    ? await repo.findCompanyByNameCountry(canonical, row.countryCode)
    : null;
  buyer ??= await repo.insertCompany({
    canonicalName: canonical || row.institution.toLowerCase(),
    displayName: row.institution,
    normalizedDomain: null, website: row.registrationUrl,
    countryCode: row.countryCode, industry: null, description: null,
    buyerType: "corporate_procurement", buyingSignal: null,
  });
  if (row.sourceId) {
    await repo.upsertCompanyRole({
      companyId: buyer.id, role: "corporate_procurement", sourceId: row.sourceId,
    });
  }

  const opportunity = await createManualOpportunity(repo, brand, {
    buyerCompanyId: buyer.id,
    origin: "vendor_registration",
    registrationOpportunityId,
    nextAction: opts?.nextAction ?? "Complete vendor registration, then qualify demand",
    actorId: opts?.actorId ?? null,
  });
  return { opportunity, buyer };
}
