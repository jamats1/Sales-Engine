import type {
  CompanyDetail, CompanyProductMatchItem, ContactListItem, NewQualityValidation, QualityCorrection,
} from "@/server/db/types";

/**
 * Autonomous company classification (Phase 8.1, section 2). Explicit
 * instruction honoured: a company is only "qualified" when it has a real,
 * evidenced product match — never from industry proximity alone ("do not
 * automatically classify large industrial companies as buyers merely
 * because they operate in relevant industries"). Only a STRONG product
 * match (2+ independent keyword matches, built in Phase 7's deterministic
 * matcher) counts as qualified; a possible/weak match is "needs more
 * research", never a buying decision.
 */
export type CompanyClassification =
  | "qualified_distributor_prospect" | "qualified_end_user_prospect" | "qualified_institutional_prospect"
  | "potential_prospect_needs_research" | "nurture_prospect" | "irrelevant_company"
  | "duplicate" | "invalid_or_non_operating";

export interface CompanyClassificationResult {
  classification: CompanyClassification;
  newStatus: "approved" | "needs_review" | "rejected";
  addFlag: string;
  removeFlags: string[];
  reasoning: string;
  /** True only for genuinely contradictory/ambiguous cases — these stay in the human exception queue regardless of score. */
  isException: boolean;
}

const INSTITUTIONAL_HINTS = /university|research institute|college|polytechnic|academic|government|tender|parastatal|municipal/i;

/**
 * Flags an earlier, independent process in this codebase already set to
 * say "a human must confirm this, regardless of score" (pipeline.ts's own
 * buyer-relevance gate, prior AI-extraction failures, name/domain/country
 * conflicts raised in earlier review passes). The autopilot must never
 * silently override one of these by auto-qualifying the company anyway —
 * that would be exactly the "AI certifies its own claim with a high
 * confidence score" failure mode the brief explicitly warns against.
 */
const HARD_GATE_FLAGS = [
  "buyer_relevance_gate", "ai_extraction_failed", "generic_platform_url", "no_website",
  "conflicting_country", "group_domain_uncertain", "review_possible_name_website_mismatch",
  "review_possible_duplicate", "review_country_mismatch",
];

export function classifyCompany(
  detail: CompanyDetail,
  validation: NewQualityValidation,
  matches: CompanyProductMatchItem[],
  duplicateOfId: string | null,
): CompanyClassificationResult {
  // 1. Invalid/non-operating — freemail/placeholder domain, confirmed by AQC.
  if (validation.recommendedDisposition === "reject" && validation.detectedIssues.some((i) => i.includes("freemail/placeholder"))) {
    return {
      classification: "invalid_or_non_operating", newStatus: "rejected", addFlag: "aqc_invalid_non_operating",
      removeFlags: [], reasoning: "Not a real business — website is a free/placeholder email domain, not a company.", isException: false,
    };
  }

  // 2. Clear duplicate (exact same domain as another record) — unambiguous, auto-resolve.
  if (duplicateOfId) {
    return {
      classification: "duplicate", newStatus: "rejected", addFlag: `aqc_duplicate_of:${duplicateOfId}`,
      removeFlags: [], reasoning: `Exact same website domain as another company record (${duplicateOfId}) — kept the more complete one.`, isException: false,
    };
  }

  // 3. Genuinely contradictory/unresolved cases stay exceptions, regardless of score, per the brief's own rule.
  const hasCountryCorrection = validation.proposedCorrections.some((c) => c.field === "countryCode");
  const websiteUnreachable = validation.detectedIssues.some((i) => i.includes("unreachable"));
  if (hasCountryCorrection && websiteUnreachable) {
    // Contrary evidence AND an unreachable site at once — a human should look, not the autopilot.
    return {
      classification: "potential_prospect_needs_research", newStatus: "needs_review", addFlag: "aqc_exception_conflicting_evidence",
      removeFlags: [], reasoning: "Conflicting country evidence and an unreachable website at the same time — needs a human look.", isException: true,
    };
  }

  const strong = matches.filter((m) => m.classification === "strong_fit");
  const possible = matches.filter((m) => m.classification === "possible_fit");

  // 4. A real, evidenced product match — qualified. Distributor/institutional/end-user split by evidence already on file.
  if (strong.length > 0) {
    const existingGateFlags = detail.brand.flags.filter((f) => HARD_GATE_FLAGS.includes(f));
    if (existingGateFlags.length > 0) {
      return {
        classification: "potential_prospect_needs_research", newStatus: "needs_review", addFlag: "aqc_gated_by_prior_flag",
        removeFlags: [],
        reasoning: `Has a strong product match, but an earlier process already flagged this record (${existingGateFlags.join(", ")}) — a human must confirm before this counts as qualified, not the autopilot.`,
        isException: true,
      };
    }
    const isDistributor = (detail.buyerType ?? "").toLowerCase().includes("distributor");
    const isInstitutional = INSTITUTIONAL_HINTS.test(`${detail.industry ?? ""} ${detail.buyerType ?? ""} ${detail.displayName}`);
    const classification: CompanyClassification = isDistributor
      ? "qualified_distributor_prospect"
      : isInstitutional
        ? "qualified_institutional_prospect"
        : "qualified_end_user_prospect";
    return {
      classification, newStatus: "approved", addFlag: `aqc_${classification}`, removeFlags: ["aqc_exception_conflicting_evidence"],
      reasoning: `Strong product match (${strong.map((m) => m.productCategory).join(", ")}) backed by real evidence — ${isDistributor ? "distributor" : isInstitutional ? "institutional" : "end-user"} prospect.`,
      isException: false,
    };
  }

  // 5. Only a weak/possible match, or evidence is thin — needs more research, not a buying decision.
  if (possible.length > 0 || validation.confidenceScore < 75) {
    return {
      classification: "potential_prospect_needs_research", newStatus: "needs_review", addFlag: "aqc_needs_more_research",
      removeFlags: [], reasoning: possible.length > 0
        ? `Only a possible (not strong) product match — ${possible.map((m) => m.productCategory).join(", ")}. Needs real research before calling it a buyer.`
        : `Data quality is still thin (confidence ${validation.confidenceScore}/100) to call this qualified or irrelevant yet.`,
      isException: false,
    };
  }

  // 6. Good data quality, zero product relevance at all — a real company, just not a Soley prospect.
  if (matches.length > 0 && strong.length === 0 && possible.length === 0) {
    return {
      classification: "irrelevant_company", newStatus: "rejected", addFlag: "aqc_irrelevant_no_product_fit",
      removeFlags: [], reasoning: "Well-documented real company, but no evidence connects it to any of the 3 Soley product catalogs.", isException: false,
    };
  }

  // 7. Fallback — not enough signal either way; nurture rather than force a call.
  return {
    classification: "nurture_prospect", newStatus: "needs_review", addFlag: "aqc_nurture",
    removeFlags: [], reasoning: "Not enough evidence yet to qualify or reject — keep for later research, don't force a decision.", isException: false,
  };
}

const ROLE_LOCALPARTS = /^(sales|info|office|admin|contact|enquiries|enquiry|support|hello|onlineshop|email|accounts|hr|general|service|orders|procurement|purchasing|customerservice|marketing|pr|investor|investorrelations|recrutement)$/i;
const INVALID_EMAIL_RE = /@(company|address|example|test|domain)\.com$/i;

/** A page scraper sometimes mis-reads an email address's own local-part as
 *  if it were a person's name (e.g. "Wirsamdb" from wirsamdb@wirsam.com —
 *  really a department/initials code, not a name). The tell is that it's a
 *  single word with no separator at all — a real "First Last" name (even
 *  one whose email is legitimately firstname.lastname@company.com, the most
 *  common real pattern) always has one. Requiring fullName itself to be a
 *  single token avoids flagging that common, genuine case. */
function looksLikeEmailLocalPartNotAName(fullName: string, email: string): boolean {
  if (/\s/.test(fullName.trim())) return false;
  const localPart = email.split("@")[0]?.toLowerCase().replace(/[^a-z0-9]/g, "") ?? "";
  const collapsedName = fullName.toLowerCase().replace(/[^a-z0-9]/g, "");
  return localPart.length > 0 && collapsedName === localPart;
}

export interface ContactDispositionResult {
  newReviewStatus: "approved" | "rejected" | "pending";
  addFlag: string | null;
  reasoning: string;
}

/** Autonomous contact processing (section 4). A generic inbox is a valid
 *  fallback contact per the brief's own rule ("use an appropriate
 *  published company contact as a fallback") — it gets approved, just
 *  correctly labeled, never upgraded to "named decision-maker". */
export function classifyContact(contact: ContactListItem, isDuplicateOfApproved: boolean): ContactDispositionResult {
  if (!contact.email) {
    return { newReviewStatus: "pending", addFlag: null, reasoning: "No email on file — nothing to act on automatically." };
  }
  if (INVALID_EMAIL_RE.test(contact.email)) {
    return { newReviewStatus: "rejected", addFlag: "aqc_invalid_placeholder", reasoning: "Matches a known placeholder/fake email pattern." };
  }
  if (isDuplicateOfApproved) {
    return { newReviewStatus: "rejected", addFlag: "aqc_duplicate_email", reasoning: "Exact duplicate of an already-approved contact's email — kept one copy." };
  }
  const localPart = contact.email.split("@")[0] ?? "";
  const hasRealTitle = !!contact.publishedTitle && !!contact.authoritySourceId;
  if (hasRealTitle) {
    return { newReviewStatus: "approved", addFlag: "aqc_confirmed_decision_maker", reasoning: "Published title with an authority source — a real named decision-maker." };
  }
  if (ROLE_LOCALPARTS.test(localPart)) {
    return { newReviewStatus: "approved", addFlag: "aqc_role_inbox_fallback", reasoning: "Generic business inbox — approved only as a fallback contact, never labeled a named buyer." };
  }
  if (looksLikeEmailLocalPartNotAName(contact.fullName, contact.email)) {
    return { newReviewStatus: "approved", addFlag: "aqc_name_is_email_artifact", reasoning: `"${contact.fullName}" is just the email address's own local-part, scraped as if it were a person's name — not a real person. Approved only as a generic fallback contact, never addressed by this string as if it were a name.` };
  }
  return { newReviewStatus: "approved", addFlag: "aqc_unconfirmed_named_contact", reasoning: "Real named person found on the company's own site, but no confirmed job title yet — usable, flagged as unconfirmed." };
}

export function pickFlagsAfter(current: string[], add: string, remove: string[]): string[] {
  const next = current.filter((f) => !remove.includes(f) && f !== add);
  next.push(add);
  return next;
}

export function pickCorrectionsToApply(corrections: QualityCorrection[]): Record<string, string> {
  const patch: Record<string, string> = {};
  for (const c of corrections) {
    if (c.field === "displayName" || c.field === "countryCode") patch[c.field] = c.proposedValue;
  }
  return patch;
}
