import { getEnv } from "@/env";
import type { EmailVerificationResult } from "@/server/db/types";
import { isPlausibleEmail, type ContactCandidate, type ContactDiscoveryContext, type ContactProvider } from "../types";

/**
 * OPTIONAL PAID provider: Hunter.io domain search + email verification.
 * Ships DISABLED in provider_settings and requires HUNTER_API_KEY plus an
 * admin-approved budget (PERMA). The adapter is covered by fixture tests;
 * it has NOT been validated against the live API (no key configured) —
 * that limitation is reported honestly in the Phase D report.
 */

const BASE = "https://api.hunter.io/v2";

interface HunterDomainSearchResponse {
  data?: {
    emails?: {
      value?: string;
      first_name?: string | null;
      last_name?: string | null;
      position?: string | null;
      department?: string | null;
      linkedin?: string | null;
      phone_number?: string | null;
      confidence?: number;
      sources?: { uri?: string }[];
    }[];
  };
  errors?: { details?: string }[];
}

interface HunterVerifyResponse {
  data?: { status?: string; result?: string; score?: number };
  errors?: { details?: string }[];
}

export class HunterProvider implements ContactProvider {
  readonly name = "hunter";
  readonly label = "Hunter.io (optional paid)";
  readonly costTier = "paid" as const;

  isConfigured(): boolean {
    return !!getEnv().HUNTER_API_KEY;
  }

  setupHint(): string | null {
    if (this.isConfigured()) return null;
    return "Set HUNTER_API_KEY in .env.local, enable the provider and approve budget in Provider & Budget settings.";
  }

  async discoverContacts(ctx: ContactDiscoveryContext): Promise<ContactCandidate[]> {
    const env = getEnv();
    if (!env.HUNTER_API_KEY) throw new Error(this.setupHint()!);
    const domain = ctx.company.normalizedDomain;
    if (!domain) return [];
    const fetchJson = ctx.fetchJson ?? defaultFetchJson;
    const url = new URL(`${BASE}/domain-search`);
    url.searchParams.set("domain", domain);
    url.searchParams.set("api_key", env.HUNTER_API_KEY);
    url.searchParams.set("limit", String(Math.min(ctx.limit, 100)));
    const res = await fetchJson(url.toString());
    if (!res.ok) throw new Error(`Hunter HTTP ${res.status}`);
    const body = res.json as HunterDomainSearchResponse;
    if (body.errors?.length) throw new Error(`Hunter: ${body.errors[0]!.details ?? "error"}`);

    const out: ContactCandidate[] = [];
    for (const e of body.data?.emails ?? []) {
      const email = (e.value ?? "").toLowerCase();
      if (!isPlausibleEmail(email)) continue;
      const name = [e.first_name, e.last_name].filter(Boolean).join(" ").trim();
      out.push({
        fullName: name || email.split("@")[0]!,
        role: e.position ?? null,
        department: e.department ?? null,
        profileUrl: e.linkedin ?? null, // URL reported by Hunter; never scraped
        email,
        emailKind: "discovered",
        phone: e.phone_number ?? null,
        confidence: (e.confidence ?? 0) >= 70 ? "high" : (e.confidence ?? 0) >= 40 ? "medium" : "low",
        evidenceUrl: e.sources?.[0]?.uri ?? `https://hunter.io/search/${domain}`,
        evidenceTitle: `Hunter domain search: ${domain}`,
        excerpt: null,
      });
      if (out.length >= ctx.limit) break;
    }
    return out;
  }

  async verifyEmail(email: string): Promise<EmailVerificationResult> {
    const env = getEnv();
    if (!env.HUNTER_API_KEY) throw new Error(this.setupHint()!);
    const res = await defaultFetchJson(`${BASE}/email-verifier?email=${encodeURIComponent(email)}&api_key=${env.HUNTER_API_KEY}`);
    if (!res.ok) throw new Error(`Hunter verify HTTP ${res.status}`);
    const body = res.json as HunterVerifyResponse;
    const s = body.data?.status ?? body.data?.result;
    if (s === "valid") return { status: "verified", provider: this.name, detail: `score=${body.data?.score ?? "n/a"}` };
    if (s === "invalid") return { status: "invalid", provider: this.name };
    if (s === "accept_all") return { status: "accept_all", provider: this.name, detail: "domain accepts all mailboxes; ownership unproven" };
    return { status: "unknown", provider: this.name, detail: `hunter status=${s}` };
  }
}

async function defaultFetchJson(url: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(getEnv().JOB_FETCH_TIMEOUT_MS) });
  return { ok: res.ok, status: res.status, json: (await res.json().catch(() => ({}))) as unknown };
}
