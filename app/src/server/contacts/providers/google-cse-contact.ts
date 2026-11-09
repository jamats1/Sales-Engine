import { getEnv } from "@/env";
import { isPlausibleEmail, nameFromEmailLocalPart, type ContactCandidate, type ContactDiscoveryContext, type ContactProvider } from "../types";

/**
 * FREE-TIER provider: Google Programmable Search contact queries.
 * Finds publicly indexed emails in snippets and public LinkedIn profile
 * URLs (as identity evidence — never scraped). Shares the google_cse
 * credentials and its 100 queries/day free quota; the router's daily call
 * limit is what keeps usage inside quota.
 */

const ENDPOINT = "https://www.googleapis.com/customsearch/v1";

interface CseItem { title?: string; link?: string; snippet?: string }

async function defaultFetchJson(url: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(getEnv().JOB_FETCH_TIMEOUT_MS) });
  return { ok: res.ok, status: res.status, json: (await res.json().catch(() => ({}))) as unknown };
}

export class GoogleCseContactProvider implements ContactProvider {
  readonly name = "google_cse_contact";
  readonly label = "Google CSE contact snippets (free tier)";
  readonly costTier = "free" as const;

  isConfigured(): boolean {
    const env = getEnv();
    return !!env.GOOGLE_CSE_API_KEY && !!env.GOOGLE_CSE_CX;
  }

  setupHint(): string | null {
    if (this.isConfigured()) return null;
    return "Set GOOGLE_CSE_API_KEY and GOOGLE_CSE_CX in .env.local (shared with company discovery).";
  }

  async discoverContacts(ctx: ContactDiscoveryContext): Promise<ContactCandidate[]> {
    if (!this.isConfigured()) throw new Error(this.setupHint()!);
    const env = getEnv();
    const fetchJson = ctx.fetchJson ?? defaultFetchJson;
    const domain = ctx.company.normalizedDomain;
    const queries: string[] = [];
    if (domain) queries.push(`"@${domain}"`);
    queries.push(`"${ctx.company.displayName}" contact email`);
    queries.push(`"${ctx.company.displayName}" site:linkedin.com/in`);

    const candidates: ContactCandidate[] = [];
    const seenEmails = new Set<string>();
    const seenProfiles = new Set<string>();

    for (const q of queries) {
      if (candidates.length >= ctx.limit) break;
      const url = new URL(ENDPOINT);
      url.searchParams.set("key", env.GOOGLE_CSE_API_KEY!);
      url.searchParams.set("cx", env.GOOGLE_CSE_CX!);
      url.searchParams.set("q", q);
      url.searchParams.set("num", "10");
      const res = await fetchJson(url.toString());
      if (!res.ok) throw new Error(`Google CSE HTTP ${res.status}`);
      const items = ((res.json as { items?: CseItem[] }).items ?? []);
      for (const item of items) {
        if (candidates.length >= ctx.limit) break;
        const snippet = item.snippet ?? "";
        // Emails visible in the snippet → discovered, with the result as evidence.
        for (const m of snippet.matchAll(/\b([a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,255}\.[a-z]{2,})\b/gi)) {
          const email = m[1]!.toLowerCase();
          if (!isPlausibleEmail(email) || seenEmails.has(email)) continue;
          seenEmails.add(email);
          const local = email.split("@")[0]!;
          const derived = nameFromEmailLocalPart(local);
          candidates.push({
            fullName: derived ?? local,
            role: null, department: null, profileUrl: null,
            email, emailKind: "discovered", phone: null,
            confidence: domain && email.endsWith("@" + domain) ? "medium" : "low",
            evidenceUrl: item.link ?? null, evidenceTitle: item.title ?? null,
            excerpt: snippet.slice(0, 300),
          });
        }
        // Public LinkedIn profile URLs → identity evidence (no scraping).
        if (item.link && /linkedin\.com\/in\//.test(item.link) && !seenProfiles.has(item.link)) {
          seenProfiles.add(item.link);
          const slug = item.link.split("/in/")[1]?.replace(/\/$/, "") ?? "";
          const derived = nameFromEmailLocalPart(slug.replace(/-[a-z0-9]{3,}$/i, ""));
          const title = (item.title ?? "").replace(/\s*[|\-–—].*$/, "").trim();
          candidates.push({
            fullName: derived ?? (title || slug),
            role: null, department: null,
            profileUrl: item.link,
            email: null, emailKind: "discovered", phone: null,
            confidence: "low",
            evidenceUrl: item.link, evidenceTitle: item.title ?? null,
            excerpt: snippet.slice(0, 300),
          });
        }
      }
    }
    return candidates;
  }
}
