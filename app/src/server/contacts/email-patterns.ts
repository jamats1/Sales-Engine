/**
 * FREE internal email-pattern candidate generation (PERMA §1).
 * Generated candidates are NOT discovered addresses: they enter the system
 * with email_status = 'generated' and can never become 'verified' without a
 * real verification-provider response (enforced by the repository drivers).
 */

function slugPart(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/** Ordered by global frequency of corporate patterns. */
export function generateEmailCandidates(fullName: string, domain: string): string[] {
  const parts = fullName.trim().split(/\s+/).map(slugPart).filter(Boolean);
  if (parts.length === 0 || !domain) return [];
  const first = parts[0]!;
  const last = parts.length > 1 ? parts[parts.length - 1]! : "";
  const locals = new Set<string>();
  if (first && last) {
    locals.add(`${first}.${last}`);
    locals.add(`${first[0]}${last}`);
    locals.add(`${first}${last[0]}`);
  }
  locals.add(first);
  if (last) locals.add(last);
  return [...locals].slice(0, 5).map((l) => `${l}@${domain.toLowerCase()}`);
}
