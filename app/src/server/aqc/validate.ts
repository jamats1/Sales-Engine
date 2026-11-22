import type { CompanyDetail, ContactListItem, NewQualityValidation, QualityCheck, QualityCorrection, QualityDisposition } from "@/server/db/types";

/**
 * Autonomous Quality Control — deterministic layer (Phase 8, section 3).
 * Human-in-the-loop by explicit choice: this NEVER writes a correction to
 * the underlying record. It only produces a scored recommendation that a
 * human accepts or rejects via reviewQualityValidation. Confidence alone
 * is never treated as proof — see computeDisposition's override rules for
 * cases this engine treats as "quarantine/reject regardless of score".
 */
export const VALIDATION_VERSION = "aqc-1.2.1";

const FREEMAIL_OR_PLACEHOLDER_DOMAINS = [
  "gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "company.com", "address.com",
  "example.com", "test.com", "domain.com",
];

const TLD_TO_COUNTRY: [RegExp, string][] = [
  [/\.co\.za$/i, "ZA"], [/\.co\.zw$/i, "ZW"], [/\.co\.ke$/i, "KE"],
  [/\.co\.bw$/i, "BW"], [/\.co\.tz$/i, "TZ"], [/\.or\.tz$/i, "TZ"], [/\.rw$/i, "RW"],
];

function hostOf(url: string | null): string | null {
  if (!url) return null;
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return null; }
}

const PAGE_TITLE_HINTS = /supplier of|leading |top \d*|best |buy lab|contact details|—.*—| – .* – /i;

function looksLikePageTitle(name: string): boolean {
  if (name.length > 55 && /[:\-–|]/.test(name)) return true;
  if (PAGE_TITLE_HINTS.test(name)) return true;
  if (name.endsWith("?")) return true;
  if (/^(distributors?|suppliers?|contact|services?)$/i.test(name.trim())) return true;
  return false;
}

export function validateCompany(detail: CompanyDetail, allCompanies: { id: string; normalizedDomain: string | null }[]): NewQualityValidation {
  const checks: QualityCheck[] = [];
  const issues: string[] = [];
  const corrections: QualityCorrection[] = [];
  const evidenceRefs: string[] = [];
  let score = 100;

  const host = hostOf(detail.website);

  // 1. Genuine business identity — not a freemail/placeholder domain.
  const isFreemail = host ? FREEMAIL_OR_PLACEHOLDER_DOMAINS.includes(host) : false;
  checks.push({ name: "genuine_business_identity", passed: !isFreemail, detail: isFreemail ? `Website domain "${host}" is a free/placeholder email provider, not a business.` : "Website domain is not a known freemail/placeholder." });
  if (isFreemail) { score -= 50; issues.push(`"${detail.displayName}" is a freemail/placeholder domain (${host}), not a real company.`); }

  // 2. Has a website at all.
  checks.push({ name: "has_website", passed: !!detail.website, detail: detail.website ?? "No website on file." });
  if (!detail.website) { score -= 15; issues.push("No website on file."); }

  // 3. Website reachability, from existing evidence (reuses the discovery pipeline's own check — never re-fetches).
  const reachEvidence = detail.evidence.find((e) => e.claimType === "website_reachable" || e.claimType === "website_unreachable");
  const unreachable = reachEvidence?.claimType === "website_unreachable";
  checks.push({ name: "website_reachable", passed: !unreachable, detail: reachEvidence?.claimText ?? "No reachability evidence on file." });
  if (unreachable) { score -= 15; issues.push("Website was unreachable when last checked."); evidenceRefs.push(reachEvidence!.sourceUrl ?? reachEvidence!.id); }

  // 4. Country consistency against an unambiguous ccTLD, when both are present.
  if (host && detail.countryCode) {
    const tldMatch = TLD_TO_COUNTRY.find(([re]) => re.test(host));
    if (tldMatch && tldMatch[1] !== detail.countryCode) {
      score -= 10;
      issues.push(`Stored country ${detail.countryCode} conflicts with domain ${host} (implies ${tldMatch[1]}).`);
      corrections.push({ field: "countryCode", currentValue: detail.countryCode, proposedValue: tldMatch[1], reason: `Domain ${host} is an unambiguous ${tldMatch[1]} ccTLD.` });
    }
  }
  checks.push({ name: "country_consistency", passed: corrections.length === 0, detail: corrections[0]?.reason ?? "No ccTLD conflict detected." });

  // 5. Industry classified.
  checks.push({ name: "industry_classified", passed: !!detail.industry, detail: detail.industry ?? "No industry recorded." });
  if (!detail.industry) { score -= 10; issues.push("No industry classification on file."); }

  // 6. Evidence completeness.
  const evCount = detail.evidence.length;
  checks.push({ name: "evidence_completeness", passed: evCount >= 2, detail: `${evCount} evidence record(s) on file.` });
  if (evCount < 2) { score -= 10; issues.push(`Only ${evCount} evidence record(s) — thin support for this record.`); }

  // 7. Name is a real name, not a scraped page title.
  const isPageTitle = looksLikePageTitle(detail.displayName);
  checks.push({ name: "name_not_page_title", passed: !isPageTitle, detail: isPageTitle ? "Display name looks like a scraped page title, not a company name." : "Display name looks like a real company name." });
  if (isPageTitle) {
    score -= 20;
    issues.push("Display name looks like a scraped page title rather than a real company name.");
    corrections.push({ field: "displayName", currentValue: detail.displayName, proposedValue: host ? host.split(".")[0]!.replace(/[-_]/g, " ") : detail.displayName, reason: "Derived from the website domain as a starting point — needs a human to confirm the real company name." });
  }

  // 8. Duplicate domain across the company database.
  const dupes = detail.normalizedDomain ? allCompanies.filter((c) => c.id !== detail.id && c.normalizedDomain === detail.normalizedDomain) : [];
  checks.push({ name: "no_duplicate_domain", passed: dupes.length === 0, detail: dupes.length ? `${dupes.length} other record(s) share this exact domain.` : "No exact-domain duplicates found." });
  if (dupes.length) { score -= 30; issues.push(`${dupes.length} other company record(s) share the exact same domain.`); }

  score = Math.max(0, Math.min(100, score));

  let disposition: QualityDisposition;
  if (isFreemail) disposition = "reject";
  else if (dupes.length) disposition = "quarantine";
  else if (score >= 90) disposition = "accept";
  else if (score >= 75) disposition = "qualify";
  else if (score >= 50) disposition = "research";
  else disposition = "quarantine";

  return {
    brandId: detail.brand.brandId, entityType: "company", entityId: detail.id,
    validationVersion: VALIDATION_VERSION, checksPerformed: checks, confidenceScore: score,
    detectedIssues: issues, proposedCorrections: corrections, evidenceRefs, recommendedDisposition: disposition,
  };
}

const ROLE_LOCALPARTS = /^(sales|info|office|admin|contact|enquiries|enquiry|support|hello|onlineshop|email|accounts|hr|general|service|orders|procurement|purchasing|customerservice|marketing|pr|investor|investorrelations|recrutement)$/i;
const INVALID_EMAIL_RE = /@(company|address|example|test|domain)\.com$/i;

export function validateContact(
  brandId: string,
  contact: ContactListItem,
  companyWebsiteHost: string | null,
  allContacts: { id: string; email: string | null }[],
): NewQualityValidation {
  const checks: QualityCheck[] = [];
  const issues: string[] = [];
  const evidenceRefs: string[] = [];
  let score = 100;

  const email = contact.email ?? "";
  const localPart = email.split("@")[0] ?? "";
  const emailHost = email.split("@")[1]?.toLowerCase() ?? null;

  // 1. Has an email at all.
  checks.push({ name: "has_email", passed: !!contact.email, detail: contact.email ?? "No email on file." });
  if (!contact.email) { score -= 40; issues.push("No email address on file."); }

  // 2. Not a known-invalid placeholder address.
  const isInvalid = contact.email ? INVALID_EMAIL_RE.test(contact.email) : false;
  checks.push({ name: "valid_address_format", passed: !isInvalid, detail: isInvalid ? "Matches a known placeholder/fake email pattern." : "Does not match a known placeholder pattern." });
  if (isInvalid) { score -= 50; issues.push("Email matches a known placeholder/fake pattern (e.g. @company.com)."); }

  // 3. Named decision-maker vs generic role inbox (never call a role inbox a named buyer).
  const isRoleInbox = ROLE_LOCALPARTS.test(localPart);
  const hasRealTitle = !!contact.publishedTitle && !!contact.authoritySourceId;
  checks.push({ name: "named_decision_maker_evidence", passed: hasRealTitle, detail: hasRealTitle ? "Has a published title with an authority source." : isRoleInbox ? "Generic role inbox — not a named person." : "Has a name, but no confirmed title/source yet." });
  if (!hasRealTitle) { score -= isRoleInbox ? 15 : 25; issues.push(isRoleInbox ? "Generic business inbox, not a named decision-maker." : "No confirmed job title or authority source — cannot be called a verified decision-maker."); }

  // 4. Email verification status (never call a generated/guessed address "verified").
  checks.push({ name: "email_status_honest", passed: true, detail: `emailStatus=${contact.emailStatus}` });
  if (contact.emailStatus === "generated") { score -= 10; issues.push("Email was pattern-generated (inferred), not technically verified."); }

  // 5. Email domain matches the company's own website domain (third-party-domain signal already used elsewhere).
  if (emailHost && companyWebsiteHost && emailHost !== companyWebsiteHost) {
    score -= 10;
    issues.push(`Email domain (${emailHost}) does not match the company's website domain (${companyWebsiteHost}).`);
  }
  checks.push({ name: "email_domain_matches_company", passed: !emailHost || !companyWebsiteHost || emailHost === companyWebsiteHost, detail: emailHost && companyWebsiteHost ? `${emailHost} vs ${companyWebsiteHost}` : "Not enough data to compare." });

  // 6. Duplicate email across contacts.
  const dupes = contact.email ? allContacts.filter((c) => c.id !== contact.id && c.email?.toLowerCase().trim() === contact.email!.toLowerCase().trim()) : [];
  checks.push({ name: "no_duplicate_email", passed: dupes.length === 0, detail: dupes.length ? `${dupes.length} other contact(s) share this exact email.` : "No exact-email duplicates found." });
  if (dupes.length) { score -= 30; issues.push(`${dupes.length} other contact record(s) share the exact same email.`); }

  score = Math.max(0, Math.min(100, score));

  let disposition: QualityDisposition;
  if (isInvalid) disposition = "reject";
  else if (dupes.length) disposition = "quarantine";
  else if (score >= 90) disposition = "accept";
  else if (score >= 75) disposition = "qualify";
  else if (score >= 50) disposition = "research";
  else disposition = "quarantine";

  return {
    brandId, entityType: "contact", entityId: contact.id,
    validationVersion: VALIDATION_VERSION, checksPerformed: checks, confidenceScore: score,
    detectedIssues: issues, proposedCorrections: [], evidenceRefs, recommendedDisposition: disposition,
  };
}
