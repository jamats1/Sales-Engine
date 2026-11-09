/**
 * Buyer-authority classifier (Stage 3a, design v2 §5).
 *
 * Deterministic and evidence-bound: a classification is produced ONLY from a
 * published job title, or from the recognition that a contact is a generic
 * inbox. Purchasing authority is NEVER inferred from a generic inbox, a
 * guessed name, or an untitled profile. The DB CHECKs back this up:
 * classification requires source + timestamp; decision_maker requires the
 * published title.
 */

import type { BuyerAuthorityClass, ConfidenceLevel } from "@/server/db/types";

export interface AuthorityClassification {
  authorityClass: BuyerAuthorityClass;
  confidence: ConfidenceLevel;
  reason: string;
}

/** Role-inbox local parts — a mailbox, not a person. */
const GENERIC_MAILBOX_RE =
  /^(info|sales|admin|contact|enquiries?|office|mail|support|hello|procurement|purchasing|tenders?|supply|supplies|marketing|reception|accounts?|orders?|sales-?team)@/i;

/** Name fields that are really placeholders, not people. */
const GENERIC_NAME_RE =
  /^(info|sales|admin|administrator|contact|office|enquiries?|support|hello|procurement|purchasing|tenders?|supply|marketing|reception|accounts?|orders?|n\/?a|unknown|-+)$/i;

/** Published titles indicating purchasing decision authority. */
const DECISION_MAKER_RES = [
  /\b(procurement|purchasing|sourcing|supply\s*chain|buying|acquisition)\b.{0,30}?\b(manager|head|director|officer|lead|executive|specialist|controller)\b/i,
  /\b(manager|head|director|chief|officer|lead)\b.{0,30}?\b(procurement|purchasing|supply\s*chain|sourcing|acquisition)\b/i,
  /\b(senior|chief|principal|lead|group|regional|category)?\s*buyer\b/i,
  /\bcategory\s+manager\b/i,
  /\bcommercial\s+(director|manager)\b/i,
  /\bcontracts?\s+(manager|director|officer)\b/i,
  /\bchief\s+operating\s+officer\b|\bcoo\b/i,
];

/** Published titles indicating technical/operational influence. */
const INFLUENCER_RES = [
  /\b(engineer|engineering|project\s+manager|technical|architect|quantity\s+surveyor|site\s+manager|maintenance|operations\s+manager|facilities)\b/i,
];

/** Published titles indicating gatekeeping/administration. */
const GATEKEEPER_RES = [
  /\b(assistant|administrator|admin|coordinator|co-ordinator|secretary|receptionist|office\s+manager|personal\s+assistant|\bpa\b|clerk)\b/i,
];

export function isGenericMailbox(email: string | null | undefined): boolean {
  return !!email && GENERIC_MAILBOX_RE.test(email.trim());
}

export function isGenericName(fullName: string | null | undefined): boolean {
  return !fullName?.trim() || GENERIC_NAME_RE.test(fullName.trim());
}

/**
 * Classify a contact's purchasing authority.
 * Returns null when there is no basis for any classification (a named
 * contact with no published title) — the DB columns stay null, never guessed.
 */
export function classifyBuyerAuthority(input: {
  fullName: string | null;
  email?: string | null;
  publishedTitle?: string | null;
}): AuthorityClassification | null {
  // Generic inboxes and unnamed contacts: authority can never be inferred —
  // the only honest classification is "generic".
  if (isGenericMailbox(input.email) || isGenericName(input.fullName)) {
    return {
      authorityClass: "generic",
      confidence: "high",
      reason: "Generic inbox or unnamed contact — purchasing authority can never be inferred from it.",
    };
  }

  const title = input.publishedTitle?.trim();
  if (!title) return null; // named person, no published title → no classification

  if (DECISION_MAKER_RES.some((re) => re.test(title))) {
    return {
      authorityClass: "decision_maker",
      confidence: "medium",
      reason: `Published title "${title}" indicates purchasing decision authority.`,
    };
  }
  if (GATEKEEPER_RES.some((re) => re.test(title))) {
    return {
      authorityClass: "gatekeeper",
      confidence: "medium",
      reason: `Published title "${title}" indicates an administrative/gatekeeping role.`,
    };
  }
  if (INFLUENCER_RES.some((re) => re.test(title))) {
    return {
      authorityClass: "influencer",
      confidence: "medium",
      reason: `Published title "${title}" indicates technical/operational influence on purchasing.`,
    };
  }
  return {
    authorityClass: "generic",
    confidence: "low",
    reason: `Published title "${title}" does not indicate a purchasing role.`,
  };
}
