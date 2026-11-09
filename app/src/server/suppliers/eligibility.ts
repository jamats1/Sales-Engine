/**
 * Deterministic supplier eligibility engine (Phase F Block 2).
 *
 * Classifies a brand's eligibility for one registration opportunity as:
 *   eligible | potentially_eligible | ineligible | unknown
 *
 * Mandatory rules (from the Block 2 authorization):
 *  1. Local incorporation mandatory + no qualifying local entity → INELIGIBLE.
 *  2. Any mandatory unverified requirement → at best POTENTIALLY ELIGIBLE.
 *  3. Closed or unavailable registration → UNKNOWN.
 *  4. Unknown foreign-supplier eligibility NEVER produces ELIGIBLE — and
 *     stays UNKNOWN until verified evidence replaces the class.
 *  5. Missing mandatory certifications block full eligibility.
 *  6. Every classification carries an explanation + supporting evidence.
 *  7. ELIGIBLE additionally requires verified status, a traceable source and
 *     a verification timestamp on the acceptance claim (enforced here, not
 *     just by the DB CHECK constraint).
 *
 * Never invents eligibility: null facts keep ceilings low; only verified,
 * positive evidence can raise a classification to ELIGIBLE. The engine is a
 * pure function — no I/O, no AI, deterministic for the same inputs.
 */

import type {
  RegistrationEligibilityStatus,
  SupplierRegistrationOpportunity,
  SupplierRegistrationRequirement,
} from "@/server/db/types";
import type { CountryRegistryEntry } from "./country-registry";
import type { RegistrationBrandProfile } from "./brand-profiles";

export interface EligibilityEvidence {
  /** What fact was used, e.g. "local_incorporation_required". */
  fact: string;
  /** Where the fact came from. */
  source: "opportunity" | "country_registry" | "brand_profile";
  /** Human-readable detail, e.g. "opportunity record: true (verified 2026-11-09)". */
  detail: string;
}

export interface EligibilityInput {
  opportunity: SupplierRegistrationOpportunity;
  requirements: SupplierRegistrationRequirement[];
  country: CountryRegistryEntry;
  brand: RegistrationBrandProfile;
  /**
   * Names of requirements/certifications already satisfied by the brand's
   * verified document library (matched case-insensitively). Empty by default
   * — an unverified mandatory requirement caps the classification.
   */
  satisfiedRequirements?: string[];
}

export interface EligibilityResult {
  status: RegistrationEligibilityStatus;
  explanation: string;
  /** Mandatory requirements/certifications not yet satisfied or verified. */
  missingRequirements: string[];
  /** Hard blockers (local incorporation, market access). */
  blockingRequirements: string[];
  nextAction: string | null;
  evidence: EligibilityEvidence[];
}

/** Resolve an opportunity fact with country-registry fallback (null stays null). */
function withFallback(
  oppValue: boolean | null,
  countryValue: boolean | null,
): { value: boolean | null; source: "opportunity" | "country_registry" } {
  return oppValue !== null
    ? { value: oppValue, source: "opportunity" }
    : { value: countryValue, source: "country_registry" };
}

export function assessEligibility(input: EligibilityInput): EligibilityResult {
  const { opportunity: o, requirements, country, brand } = input;
  const satisfied = new Set((input.satisfiedRequirements ?? []).map((s) => s.toLowerCase()));
  const isSatisfied = (name: string) => satisfied.has(name.toLowerCase());

  const evidence: EligibilityEvidence[] = [];
  const reasons: string[] = [];
  const missing: string[] = [];
  const blocking: string[] = [];
  const multilateral = o.countryCode === "XX" || country.region === "multilateral";
  const hasLocalEntity = !multilateral && brand.entityCountries.includes(o.countryCode);

  // ── Rule 3: closed / unavailable registration → UNKNOWN ───────────────
  if (o.registrationModel === "closed" || o.registrationModel === "unavailable") {
    evidence.push({
      fact: "registration_model", source: "opportunity",
      detail: `registration model is "${o.registrationModel}" — eligibility cannot be assessed`,
    });
    return {
      status: "unknown",
      explanation: `Registration is ${o.registrationModel} at ${o.institution}; eligibility cannot be assessed until registration reopens or becomes available.`,
      missingRequirements: [], blockingRequirements: [],
      nextAction: "Monitor the portal for the next registration window.",
      evidence,
    };
  }

  // ── Rule 1: local incorporation mandatory + no entity → INELIGIBLE ────
  const incorporationMandated =
    o.eligibilityClass === "local_incorporation_mandatory" ||
    withFallback(o.localIncorporationRequired, country.localIncorporationRequired).value === true;
  if (incorporationMandated && !multilateral && !hasLocalEntity) {
    const src = o.eligibilityClass === "local_incorporation_mandatory" ? "opportunity"
      : o.localIncorporationRequired !== null ? "opportunity" : "country_registry";
    evidence.push(
      { fact: "local_incorporation_required", source: src, detail: `local incorporation is mandatory in ${o.countryCode}` },
      { fact: "entity_countries", source: "brand_profile", detail: `no qualifying local entity configured for ${o.countryCode}` },
    );
    blocking.push(`Local incorporation required in ${o.countryCode} (${country.name ?? "unresearched country"})`);
    return {
      status: "ineligible",
      explanation: `Local incorporation is mandatory and the brand has no qualifying local entity in ${o.countryCode}. Registration is not possible without establishing a local legal entity.`,
      missingRequirements: [], blockingRequirements: blocking,
      nextAction: `Do not pursue unless a local legal entity is established in ${o.countryCode}.`,
      evidence,
    };
  }
  if (incorporationMandated && hasLocalEntity) {
    evidence.push({
      fact: "entity_countries", source: "brand_profile",
      detail: `qualifying local entity configured for ${o.countryCode} — incorporation requirement met`,
    });
  }

  // Classification ceiling — starts at eligible; every unresolved concern
  // lowers it. Declared before the first rule that may use it.
  let ceiling: RegistrationEligibilityStatus = "eligible";
  const setCeiling = (cap: RegistrationEligibilityStatus, reason: string) => {
    if (cap === "unknown") ceiling = "unknown";
    else if (cap === "potentially_eligible" && ceiling === "eligible") ceiling = "potentially_eligible";
    reasons.push(reason);
  };

  // ── Market access: accepted supplier countries ─────────────────────────
  if (o.acceptedSupplierCountries !== null) {
    const overlap = brand.entityCountries.filter((c) => o.acceptedSupplierCountries!.includes(c));
    if (overlap.length === 0) {
      if (brand.entityCountries.length === 0) {
        evidence.push({
          fact: "accepted_supplier_countries", source: "opportunity",
          detail: `accepted supplier countries: ${o.acceptedSupplierCountries.join(", ")}; brand entity countries not configured — acceptance unverified`,
        });
        missing.push(`Verify supplier-country acceptance (${o.acceptedSupplierCountries.join(", ")})`);
        setCeiling("potentially_eligible", "supplier-country acceptance is restricted and the brand's entity countries are not configured");
      } else {
        evidence.push(
          { fact: "accepted_supplier_countries", source: "opportunity", detail: `accepted: ${o.acceptedSupplierCountries.join(", ")}` },
          { fact: "entity_countries", source: "brand_profile", detail: `brand entities: ${brand.entityCountries.join(", ")} — no overlap` },
        );
        blocking.push(`Supplier country not accepted (accepted: ${o.acceptedSupplierCountries.join(", ")})`);
        return {
          status: "ineligible",
          explanation: `This registration only accepts suppliers from ${o.acceptedSupplierCountries.join(", ")}, and the brand has no entity in any accepted country.`,
          missingRequirements: [], blockingRequirements: blocking,
          nextAction: "Do not pursue from the current entity structure.",
          evidence,
        };
      }
    } else {
      evidence.push({
        fact: "accepted_supplier_countries", source: "opportunity",
        detail: `brand entity in accepted country: ${overlap.join(", ")}`,
      });
    }
  }

  // ── Rule 4: unknown foreign-supplier eligibility → UNKNOWN ────────────
  // Unknown stays unknown until verified evidence REPLACES the class with a
  // positive classification. A verified source that still reports "unknown"
  // does not resolve eligibility.
  if (o.eligibilityClass === "unknown") {
    evidence.push({
      fact: "eligibility_class", source: "opportunity",
      detail: `foreign-supplier eligibility is unknown (verification status: ${o.verificationStatus})`,
    });
    setCeiling("unknown", "foreign-supplier eligibility is unknown — no verified evidence resolves it");
  } else if (o.eligibilityClass === "international_conditional") {
    evidence.push({
      fact: "eligibility_class", source: "opportunity",
      detail: "international suppliers accepted conditionally — conditions must be verified",
    });
    setCeiling("potentially_eligible", "international suppliers are accepted only under conditions that need verification");
  } else if (o.eligibilityClass === "local_representative_mandatory") {
    // handled below with the representative fact
  } else {
    evidence.push({
      fact: "eligibility_class", source: "opportunity",
      detail: `foreign-supplier eligibility: ${o.eligibilityClass}`,
    });
  }

  // ── Local representative ───────────────────────────────────────────────
  const representative = withFallback(o.localRepresentativeRequired, country.localRepresentativeRequired);
  if (
    (o.eligibilityClass === "local_representative_mandatory" || representative.value === true) &&
    !multilateral && !hasLocalEntity
  ) {
    evidence.push({
      fact: "local_representative_required", source: representative.source,
      detail: "a local representative is required; none configured for this country",
    });
    missing.push(`Appoint or verify a local representative in ${o.countryCode}`);
    setCeiling("potentially_eligible", "a local representative is required and none is configured");
  }

  // ── Local tax registration ─────────────────────────────────────────────
  const tax = withFallback(o.localTaxRegistrationRequired, country.localTaxRegistrationRequired);
  if (tax.value === true && !multilateral && !hasLocalEntity) {
    evidence.push({
      fact: "local_tax_registration_required", source: tax.source,
      detail: "local tax registration is required and not configured for this country",
    });
    missing.push(`Complete local tax registration in ${o.countryCode}`);
    setCeiling("potentially_eligible", "local tax registration is required");
  }

  // ── Local language ─────────────────────────────────────────────────────
  const language = withFallback(o.localLanguageRequired, null);
  if (language.value === true) {
    evidence.push({
      fact: "local_language_required", source: "opportunity",
      detail: "registration materials must be submitted in the local language",
    });
    missing.push("Prepare registration materials in the required local language");
    setCeiling("potentially_eligible", "local-language submission is required");
  }

  // ── Rule 2: mandatory requirements must be satisfied/verified ─────────
  let unsatisfiedMandatory = 0;
  for (const req of requirements) {
    if (!req.mandatory) continue;
    if (!isSatisfied(req.name)) {
      evidence.push({
        fact: "mandatory_requirement", source: "opportunity",
        detail: `mandatory ${req.requirementType} requirement not satisfied: "${req.name}"`,
      });
      missing.push(req.name);
      unsatisfiedMandatory++;
    } else {
      evidence.push({
        fact: "mandatory_requirement", source: "brand_profile",
        detail: `mandatory ${req.requirementType} requirement satisfied: "${req.name}"`,
      });
    }
  }
  if (unsatisfiedMandatory > 0) {
    setCeiling("potentially_eligible", "one or more mandatory requirements are not yet satisfied or verified");
  }

  // ── Rule 5: missing mandatory certifications block full eligibility ───
  const missingCerts = o.requiredCertifications.filter((c) => !isSatisfied(c));
  for (const cert of missingCerts) {
    evidence.push({
      fact: "required_certification", source: "opportunity",
      detail: `required certification not held/verified: "${cert}"`,
    });
    missing.push(cert);
  }
  for (const cert of o.requiredCertifications.filter((c) => isSatisfied(c))) {
    evidence.push({
      fact: "required_certification", source: "brand_profile",
      detail: `required certification held/verified: "${cert}"`,
    });
  }
  if (missingCerts.length > 0) {
    setCeiling("potentially_eligible", `missing mandatory certifications: ${missingCerts.join(", ")}`);
  }

  // ── Verified-evidence gate: ELIGIBLE requires verified, traceable proof ──
  // Enforced in the engine (not just the DB CHECK): a positive acceptance
  // claim without verified status, a traceable source and a verification
  // timestamp can never produce ELIGIBLE.
  if (ceiling === "eligible") {
    if (o.verificationStatus !== "verified") {
      evidence.push({
        fact: "verification_status", source: "opportunity",
        detail: `foreign-supplier acceptance claim (${o.eligibilityClass}) is not verified (status: ${o.verificationStatus})`,
      });
      setCeiling(
        o.verificationStatus === "unverifiable" ? "unknown" : "potentially_eligible",
        `foreign-supplier acceptance is recorded as "${o.eligibilityClass}" but is not verified`,
      );
    } else if (o.sourceId === null) {
      evidence.push({
        fact: "source", source: "opportunity",
        detail: "acceptance is marked verified but no traceable source is linked",
      });
      setCeiling("potentially_eligible", "acceptance is marked verified but has no traceable source");
    } else if (o.lastCheckedAt === null) {
      evidence.push({
        fact: "last_checked_at", source: "opportunity",
        detail: "acceptance is marked verified but has no verification timestamp",
      });
      setCeiling("potentially_eligible", "acceptance is marked verified but has no verification timestamp");
    }
  }

  // ── Final classification ───────────────────────────────────────────────
  const status = ceiling;
  const dedupedMissing = [...new Set(missing)];
  let explanation: string;
  let nextAction: string | null;
  if (status === "eligible") {
    // Positive verdict: name the official evidence explicitly.
    evidence.push({
      fact: "verified_acceptance", source: "opportunity",
      detail: `foreign-supplier acceptance verified via source ${o.sourceId} (checked ${o.lastCheckedAt})`,
    });
    explanation = `Foreign suppliers are accepted by ${o.institution}, verified against an official source (checked ${o.lastCheckedAt}), and all mandatory requirements and certifications are satisfied.`;
    nextAction = "Proceed with registration preparation.";
  } else if (status === "potentially_eligible") {
    explanation = `Potentially eligible: ${reasons.join("; ")}. Outstanding: ${dedupedMissing.slice(0, 5).join("; ") || "verification of conditions"}.`;
    nextAction = dedupedMissing.length > 0
      ? `Verify/resolve: ${dedupedMissing[0]}.`
      : "Verify the stated conditions with the portal before proceeding.";
  } else {
    explanation = `Eligibility unknown: ${reasons.join("; ") || "insufficient verified information"}. No eligibility is assumed without evidence.`;
    nextAction = `Research ${o.portalName ?? o.institution} registration terms manually (official sources only).`;
  }

  return {
    status, explanation,
    missingRequirements: dedupedMissing,
    blockingRequirements: blocking,
    nextAction, evidence,
  };
}
