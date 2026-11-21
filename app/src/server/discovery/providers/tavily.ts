import { getEnv } from "@/env";
import type { RawCandidate, SearchContext, SearchProvider } from "../types";
import { countryName } from "@/lib/countries";

/**
 * Tavily full-web search provider (PRD §9 adapter). Replaces Google
 * Programmable Search (google-cse.ts) as the primary full-web discovery
 * source — Google's Custom Search JSON API closed to new customers on
 * 2026-01-20. Free tier: 1,000 search credits/month, no card required.
 * Requires TAVILY_API_KEY. https://docs.tavily.com
 *
 * Returns raw candidates whose details are then enriched by the pipeline's
 * own fetch/AI steps — the API result itself is the discovery evidence,
 * same contract as every other provider here.
 */

const ENDPOINT = "https://api.tavily.com/search";

// Noise sources that are never a prospect's own primary website.
const EXCLUDE_DOMAINS = ["wikipedia.org", "linkedin.com", "indeed.com", "glassdoor.com", "facebook.com", "youtube.com"];

interface TavilyResult {
  title?: string;
  url?: string;
  content?: string;
}

export class TavilyProvider implements SearchProvider {
  readonly name = "tavily";
  readonly label = "Tavily Web Search (API key required)";

  isConfigured(): boolean {
    return !!getEnv().TAVILY_API_KEY;
  }

  setupHint(): string | null {
    if (this.isConfigured()) return null;
    return "Set TAVILY_API_KEY in .env.local (free tier: 1,000 search credits/month, no card required, at tavily.com).";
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
        [filters.niche, filters.buyerType, "company", g].filter(Boolean).join(" ").replace(/\s+/g, " ").trim(),
      );
    }
    if (filters.queries?.length) queries.push(...filters.queries);
    return queries;
  }

  async search(ctx: SearchContext): Promise<RawCandidate[]> {
    const env = getEnv();
    if (!this.isConfigured()) {
      throw new Error(this.setupHint() ?? "Tavily not configured");
    }
    const out: RawCandidate[] = [];
    let calls = 0;
    for (const q of this.buildQueries(ctx)) {
      if (out.length >= ctx.limit) break;
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.TAVILY_API_KEY}` },
        body: JSON.stringify({
          query: q,
          search_depth: "basic",
          topic: "general",
          max_results: Math.min(20, ctx.limit - out.length),
          exclude_domains: EXCLUDE_DOMAINS,
        }),
        signal: AbortSignal.timeout(env.JOB_FETCH_TIMEOUT_MS),
      });
      calls += 1;
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(`Tavily HTTP ${res.status}: ${body.slice(0, 200)}`);
      }
      const json = (await res.json()) as { results?: TavilyResult[] };
      for (const item of json.results ?? []) {
        if (!item.url) continue;
        out.push({
          name: (item.title ?? "").replace(/\s*[|\-–—]\s*[^|\-–—]{0,60}$/, "").trim() || item.url,
          website: item.url,
          countryCode: null, // resolved later from page/filters, never guessed here
          industry: null,
          description: item.content ?? null,
          buyerType: ctx.filters.buyerType || null,
          buyingSignal: null,
          sourceUrl: item.url,
          sourceTitle: item.title ?? null,
        });
        if (out.length >= ctx.limit) break;
      }
    }
    await ctx.recordUsage(this.name, calls);
    return out;
  }
}
