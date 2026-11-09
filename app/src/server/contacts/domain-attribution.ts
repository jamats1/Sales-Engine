/**
 * Email-domain attribution (Phase 1A). Classifies the relationship between
 * an email's domain and the company whose website displayed it:
 *
 *  - same            → attach to that company.
 *  - group_candidate → looks like a group/subsidiary domain (devkisteel ↔
 *                      devkigroupke, elsewedy ↔ elsewedyelectric); attach but
 *                      flag `group_domain_uncertain` for human review.
 *  - unrelated       → third party; NEVER attach to the host company. The
 *                      router reassigns it to the real domain owner.
 *
 * Heuristics are deliberately conservative about *reassignment* and liberal
 * about *flagging*: a false group_candidate only costs a human glance, a
 * false unrelated attribution corrupts the record.
 */

export type DomainRelationship = "same" | "group_candidate" | "unrelated";

// Common two-part public suffixes seen in our target markets.
const TWO_PART_SUFFIXES = new Set([
  "co.za", "co.uk", "co.ke", "or.ke", "co.tz", "co.ug", "co.ng", "com.ng",
  "co.il", "com.au", "com.br", "com.cn", "co.in", "com.mx", "com.ar", "co.bw", "co.na",
]);

// Generic business words that prove nothing about group membership.
const GENERIC_TOKENS = new Set([
  "united", "global", "group", "inter", "international", "trans", "euro",
  "afri", "africa", "mega", "prime", "first", "national", "world", "east", "west",
]);

function stripWww(host: string): string {
  return host.toLowerCase().replace(/^www\./, "");
}

/** Registrable-looking core: handles common two-part suffixes. */
export function domainCore(host: string): string {
  const h = stripWww(host);
  const parts = h.split(".");
  if (parts.length >= 3) {
    const lastTwo = parts.slice(-2).join(".");
    if (TWO_PART_SUFFIXES.has(lastTwo)) return parts[parts.length - 3]!;
  }
  return parts.length >= 2 ? parts[parts.length - 2]! : h;
}

function alphaOnly(s: string): string {
  return s.replace(/[^a-z]/g, "");
}

export function classifyDomainRelationship(emailDomain: string, companyDomain: string | null): DomainRelationship {
  if (!companyDomain) return "same"; // no basis to doubt the host page
  const emailHost = stripWww(emailDomain);
  const companyHost = stripWww(companyDomain);
  if (emailHost === companyHost) return "same";

  const a = alphaOnly(domainCore(emailHost));
  const b = alphaOnly(domainCore(companyHost));
  if (!a || !b) return "unrelated";
  if (a === b) return "group_candidate"; // hyphenation variants: unitedscientific ↔ united-scientific

  const shorter = a.length <= b.length ? a : b;
  const longer = a.length <= b.length ? b : a;
  if (shorter.length >= 5 && longer.includes(shorter)) return "group_candidate"; // elsewedy ⊂ elsewedyelectric

  // Shared distinctive prefix (devki… ↔ devki…), excluding generic words.
  let prefix = 0;
  while (prefix < Math.min(a.length, b.length) && a[prefix] === b[prefix]) prefix++;
  if (prefix >= 5 && !GENERIC_TOKENS.has(a.slice(0, prefix))) return "group_candidate";

  return "unrelated";
}
