import { getEnv } from "@/env";
import type { RawCandidate, SearchContext, SearchProvider } from "../types";
import { countryName } from "@/lib/countries";

/**
 * Google Programmable Search Engine provider (licensed API; free tier
 * 100 queries/day). Requires GOOGLE_CSE_API_KEY + GOOGLE_CSE_CX.
 * Returns raw candidates whose details are then enriched by the pipeline's
 * own fetch/AI steps — the API result itself is the discovery evidence.
 */

const ENDPOINT = "https://www.googleapis.com/customsearch/v1";

interface CseItem {
  title?: string;
  link?: string;
  snippet?: string;
  pagemap?: { metatags?: Record<string, string>[] };
}

export class GoogleCseProvider implements SearchProvider {
  readonly name = "google_cse";
  readonly label = "Google Programmable Search (API key required)";

  isConfigured(): boolean {
    const env = getEnv();
    return !!env.GOOGLE_CSE_API_KEY && !!env.GOOGLE_CSE_CX;
  }

  setupHint(): string | null {
    if (this.isConfigured()) return null;
    return "Set GOOGLE_CSE_API_KEY and GOOGLE_CSE_CX in .env.local (free tier: 100 queries/day at programmablesearchengine.google.com).";
  }

  private buildQueries(ctx: SearchContext): string[] {
    const { filters } = ctx;
    const geo = filters.geography.toLowerCase();
    const geoTerms =
      geo === "worldwide" || !geo
        ? [""]
        : geo.split(",").map((c) => countryName(c.trim().toUpperCase())).filter((n) => n && !n.startsWith("—"));
    const queries: string[] = [];
    for (const g of geoTerms.length ? geoTerms : [""]) {
      queries.push(
        [filters.niche, filters.buyerType, "company", g, "-jobs -salary -wikipedia"]
          .filter(Boolean).join(" ").replace(/\s+/g, " ").trim(),
      );
    }
    if (filters.queries?.length) queries.push(...filters.queries);
    return queries;
  }

  async search(ctx: SearchContext): Promise<RawCandidate[]> {
    const env = getEnv();
    if (!this.isConfigured()) {
      throw new Error(this.setupHint() ?? "Google CSE not configured");
    }
    const out: RawCandidate[] = [];
    let calls = 0;
    for (const q of this.buildQueries(ctx)) {
      if (out.length >= ctx.limit) break;
      const url = new URL(ENDPOINT);
      url.searchParams.set("key", env.GOOGLE_CSE_API_KEY!);
      url.searchParams.set("cx", env.GOOGLE_CSE_CX!);
      url.searchParams.set("q", q);
      url.searchParams.set("num", String(Math.min(10, ctx.limit - out.length)));
      const res = await fetch(url, { signal: AbortSignal.timeout(env.JOB_FETCH_TIMEOUT_MS) });
      calls += 1;
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(`Google CSE HTTP ${res.status}: ${body.slice(0, 200)}`);
      }
      const json = (await res.json()) as { items?: CseItem[] };
      for (const item of json.items ?? []) {
        if (!item.link) continue;
        const meta = item.pagemap?.metatags?.[0] ?? {};
        out.push({
          name: (item.title ?? "").replace(/\s*[|\-–—]\s*[^|\-–—]{0,60}$/, "").trim() || item.link,
          website: item.link,
          countryCode: null, // resolved later from page/filters, never guessed here
          industry: null,
          description: item.snippet ?? null,
          buyerType: ctx.filters.buyerType || null,
          buyingSignal: null,
          sourceUrl: item.link,
          sourceTitle: item.title ?? null,
        });
        if (out.length >= ctx.limit) break;
      }
    }
    await ctx.recordUsage(this.name, calls);
    return out;
  }
}
