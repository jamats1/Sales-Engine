import { getEnv } from "@/env";

/**
 * Private-access email allowlist (AI Sales).
 *
 * AUTHORIZED_EMAILS (server-only env var): comma / semicolon / whitespace /
 * newline separated emails. Entries are normalized to trimmed lowercase
 * before comparison. When the variable is unset or empty the allowlist is
 * INACTIVE (open mode) — that is the local-dev/test default. Production sets
 * AUTHORIZED_EMAILS in .env.local (never committed) and never needs a code
 * change to add or remove an email.
 */

let cached: { raw: string | undefined; emails: Set<string> } | null = null;

export function getAuthorizedEmails(): Set<string> {
  const raw = getEnv().AUTHORIZED_EMAILS;
  if (cached && cached.raw === raw) return cached.emails;
  const emails = new Set(
    (raw ?? "")
      .split(/[\s,;]+/)
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.length > 0),
  );
  cached = { raw, emails };
  return emails;
}

/** True when an allowlist is configured. Unset/empty = open mode (dev). */
export function isAllowlistActive(): boolean {
  return getAuthorizedEmails().size > 0;
}

/** Normalize exactly the way the allowlist is normalized before checking. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isAuthorizedEmail(email: string): boolean {
  const allow = getAuthorizedEmails();
  if (allow.size === 0) return true; // open mode (dev/test)
  return allow.has(normalizeEmail(email));
}
