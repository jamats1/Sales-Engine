/**
 * Company name canonicalization for dedupe and display.
 * Strips legal suffixes and punctuation so "Acme (Pty) Ltd." ≈ "Acme".
 */

const LEGAL_SUFFIXES = [
  "pty ltd", "pty", "ltd", "limited", "llc", "llp", "inc", "incorporated",
  "gmbh", "sarl", "s.a.r.l", "sa", "s.a", "bv", "b.v", "nv", "n.v", "oy", "ab",
  "co", "company", "corp", "corporation", "plc", "llp", "kg", "srl", "s.r.l",
  "spa", "s.p.a", "lda", "pte", "sdn bhd", "bhd", "dmcc", "fzco", "fze",
  "group", "holdings", "enterprises", "international", "intl",
];

const SUFFIX_RE = new RegExp(
  `(?:^|[\\s,()])(${LEGAL_SUFFIXES.map((s) => s.replace(/[.]/g, "\\.").replace(/\s/g, "\\s")).join("|")})(?=[\\s,().]|$)`,
  "gi",
);

export function normalizeCompanyName(name: string | null | undefined): string {
  if (!name) return "";
  let s = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // strip diacritics
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[.,()"]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Remove legal suffixes (repeat for chains like "Acme Group Ltd").
  for (let i = 0; i < 3; i++) {
    const next = s.replace(SUFFIX_RE, " ").replace(/\s+/g, " ").trim();
    if (next === s) break;
    s = next;
  }
  return s;
}

/** Identity key used for idempotent job results when no domain is known. */
export function identityKey(domain: string | null, name: string, country: string | null): string {
  if (domain) return `d:${domain}`;
  return `n:${normalizeCompanyName(name)}|${(country ?? "").toUpperCase()}`;
}

/**
 * Person-name normalization for contact dedupe (Phase C). Collapses internal
 * whitespace so the generated `normalized_name` column (lower + trim) sees a
 * canonical form: "Amina  Korir" and "amina korir" dedupe to one contact.
 */
export function normalizePersonName(name: string): string {
  return name.normalize("NFKC").replace(/\s+/g, " ").trim();
}
