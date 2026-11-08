/**
 * Domain canonicalization. Two inputs referring to the same website must
 * collapse to one canonical domain; this is the primary dedupe key.
 */

/** Extract and normalize a domain from a URL or bare domain string. */
export function normalizeDomain(input: string | null | undefined): string | null {
  if (!input) return null;
  let s = input.trim().toLowerCase();
  if (!s) return null;
  // Add scheme so URL parsing works for bare domains.
  if (!/^https?:\/\//.test(s)) s = `https://${s}`;
  let hostname: string;
  try {
    hostname = new URL(s).hostname;
  } catch {
    return null;
  }
  hostname = hostname.replace(/^www\./, "").replace(/\.$/, "");
  if (!hostname.includes(".")) return null; // not a real domain
  if (/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) return null; // raw IP, not a company domain
  return hostname;
}

/** Normalize a full website URL to a canonical https://domain form. */
export function normalizeWebsite(input: string | null | undefined): string | null {
  const domain = normalizeDomain(input);
  return domain ? `https://${domain}` : null;
}

/** Domains that host many unrelated entities — not usable as a company identity. */
const GENERIC_DOMAINS = new Set([
  "facebook.com", "instagram.com", "twitter.com", "x.com", "linkedin.com",
  "youtube.com", "tiktok.com", "wa.me", "whatsapp.com", "goo.gl", "bit.ly",
  "linktr.ee", "gmail.com", "yahoo.com", "hotmail.com", "outlook.com",
]);

export function isGenericPlatformDomain(domain: string | null): boolean {
  if (!domain) return false;
  return GENERIC_DOMAINS.has(domain);
}
