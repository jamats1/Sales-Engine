import type { EmailVerificationResult, EnrichmentCandidate } from "@/server/db/types";
import type { FetchHtmlResult } from "@/server/fetch/polite-fetch";

/**
 * Contact provider abstraction (Phase D, PERMA). Mirrors the discovery
 * provider pattern: providers are swappable, honest about configuration,
 * and every candidate carries provenance. FREE providers are the permanent
 * foundation; PAID providers are optional upgrades that must pass the
 * router's budget checks before they run.
 */

export interface ContactCandidate {
  fullName: string;
  role: string | null;
  department: string | null;
  profileUrl: string | null;
  email: string | null;
  /** `discovered` = seen on a real source; `generated` = pattern candidate. */
  emailKind: "discovered" | "generated";
  phone: string | null;
  confidence: "low" | "medium" | "high";
  /** Where this candidate was found (evidence). Null only for generated. */
  evidenceUrl: string | null;
  evidenceTitle: string | null;
  /** Verbatim text around the finding. */
  excerpt: string | null;
}

export interface ContactDiscoveryContext {
  brandId: string;
  company: EnrichmentCandidate;
  limit: number;
  /** Injectable HTML fetcher (politeFetchHtml in prod, fixture in tests). */
  fetchHtml?: (url: string) => Promise<FetchHtmlResult>;
  /** Injectable JSON fetcher for API providers (tests use fixtures). */
  fetchJson?: (url: string) => Promise<{ ok: boolean; status: number; json: unknown }>;
}

export interface ContactProvider {
  readonly name: string;
  readonly label: string;
  readonly costTier: "free" | "paid";
  isConfigured(): boolean;
  /** Human-readable setup requirement when not configured. */
  setupHint(): string | null;
  discoverContacts(ctx: ContactDiscoveryContext): Promise<ContactCandidate[]>;
  /** Optional real email verification — the only path to status `verified`. */
  verifyEmail?(email: string): Promise<EmailVerificationResult>;
}

/** Shared junk-mail filter used by extraction providers. */
const JUNK_LOCAL = /^(example|test|noreply|no-reply|donotreply|mailer-daemon|postmaster|webmaster|abuse|privacy|legal|press|media|careers2?)$/i;
const JUNK_DOMAINS = /(example\.|sentry\.|wixpress|schema\.org|w3\.org|placeholder)/i;

export function isPlausibleEmail(email: string): boolean {
  if (email.length > 120) return false;
  const m = email.match(/^([a-z0-9._%+-]{1,64})@([a-z0-9.-]{1,255}\.[a-z]{2,})$/i);
  if (!m) return false;
  if (JUNK_LOCAL.test(m[1]!)) return false;
  if (JUNK_DOMAINS.test(m[2]!)) return false;
  return true;
}

/** first.last@example.com → "First Last" (derived, low confidence). */
export function nameFromEmailLocalPart(local: string): string | null {
  const parts = local.split(/[._-]+/).filter((p) => /^[a-zá-ü']{2,}$/i.test(p));
  if (parts.length < 2 || parts.length > 4) return null;
  return parts.map((p) => p[0]!.toUpperCase() + p.slice(1).toLowerCase()).join(" ");
}
