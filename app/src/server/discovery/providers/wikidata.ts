import { getEnv } from "@/env";
import type { RawCandidate, SearchContext, SearchProvider } from "../types";

/**
 * Wikidata SPARQL provider — free, no API key, CC0 data.
 * Finds companies (instance of business, Q4830453) headquartered in the
 * target countries that have an official website (P856) recorded.
 * Countries are matched by their ISO 3166-1 alpha-2 code (P297), so no
 * static QID map is needed. The Wikidata item URL is stored as the
 * discovery evidence source; the pipeline's own website fetch and scoring
 * do the qualification. Niche/buyer-type free text is applied as an
 * honest client-side keyword filter over labels + descriptions — matches
 * are kept, non-matches discarded, never fabricated.
 */

const ENDPOINT = "https://query.wikidata.org/sparql";
const USER_AGENT = "SoleyHuandaSalesEngine/0.1 (B2B prospect research; contact: dev@soleyb2b.com)";

interface SparqlBinding {
  item: { value: string };
  itemLabel: { value: string };
  website: { value: string };
  desc?: { value: string };
}

function buildQuery(isoCountry: string, limit: number): string {
  // Inner subquery with optimizer "None": resolve the country once, stream its
  // entities, keep businesses with an official site, LIMIT early. Labels are
  // resolved only for the limited set — without this, large countries (GB, DE)
  // exceed the WDQS 60s server timeout. Type check is direct-instance + one
  // subclass hop (the full transitive closure P279* times out), so deeply
  // nested company subtypes are a known coverage gap of this source.
  return `
SELECT ?item ?itemLabel ?website ?desc WHERE {
  {
    SELECT DISTINCT ?item ?website ?desc WHERE {
      hint:Query hint:optimizer "None" .
      ?country wdt:P297 "${isoCountry}" .
      ?item wdt:P17 ?country .
      ?item wdt:P856 ?website .
      ?item wdt:P31/wdt:P279 wd:Q4830453 .
      OPTIONAL { ?item schema:description ?desc . FILTER(LANG(?desc) = "en") }
    }
    LIMIT ${limit}
  }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}
`.trim();
}

function keywordScore(text: string, terms: string[]): number {
  const hay = text.toLowerCase();
  let hits = 0;
  for (const t of terms) if (t && hay.includes(t)) hits += 1;
  return hits;
}

export class WikidataProvider implements SearchProvider {
  readonly name = "wikidata";
  readonly label = "Wikidata company graph (free, no key)";

  isConfigured(): boolean {
    return true;
  }

  setupHint(): string | null {
    return null;
  }

  async search(ctx: SearchContext): Promise<RawCandidate[]> {
    const env = getEnv();
    const geo = ctx.filters.geography.toLowerCase();
    const countries =
      geo === "worldwide" || !geo
        ? [] // worldwide: no country constraint would swamp WDQS; require explicit countries
        : geo.split(",").map((c) => c.trim().toUpperCase()).filter(Boolean);
    if (countries.length === 0) {
      throw new Error(
        "Wikidata provider requires an explicit country list (e.g. ZA,NG,KE) — 'worldwide' is not supported by this provider.",
      );
    }

    // Honest keyword filter built from the job's niche + buyer type.
    const terms = `${ctx.filters.niche} ${ctx.filters.buyerType}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3);

    const out: RawCandidate[] = [];
    // Dedupe by Wikidata item — one company can have several P856 websites.
    const seenItems = new Set<string>();
    let calls = 0;

    const countryErrors: string[] = [];

    for (const cc of countries) {
      if (out.length >= ctx.limit) break;
      // Fetch extra rows because the keyword filter discards non-matches.
      const url = new URL(ENDPOINT);
      url.searchParams.set("query", buildQuery(cc, Math.max(120, ctx.limit * 8)));
      url.searchParams.set("format", "json");

      // One retry per country: WDQS returns transient 502/503 under load.
      // A single country's failure must not abort a multi-country job —
      // errors are surfaced via stderr and, if every country failed, thrown.
      let json: { results?: { bindings?: SparqlBinding[] } } | null = null;
      for (let attempt = 1; attempt <= 2 && !json; attempt++) {
        try {
          const res = await fetch(url, {
            headers: { "User-Agent": USER_AGENT, Accept: "application/sparql-results+json" },
            // SPARQL with subclass traversal is heavier than a page fetch.
            signal: AbortSignal.timeout(Math.max(env.JOB_FETCH_TIMEOUT_MS, 55000)),
          });
          calls += 1;
          if (!res.ok) {
            const body = await res.text().catch(() => "");
            throw new Error(`HTTP ${res.status}: ${body.slice(0, 120)}`);
          }
          json = (await res.json()) as { results?: { bindings?: SparqlBinding[] } };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (attempt === 2) {
            countryErrors.push(`${cc}: ${msg}`);
            console.error(`[wikidata] query failed for ${cc} after 2 attempts: ${msg}`);
          } else {
            await new Promise((r) => setTimeout(r, 3000));
          }
        }
      }
      if (!json) continue;
      const rows = json.results?.bindings ?? [];

      const ranked = rows
        .map((r) => ({
          r,
          score:
            terms.length === 0
              ? 1 // no filter terms: everything passes
              : keywordScore(`${r.itemLabel.value} ${r.desc?.value ?? ""}`, terms),
        }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score);

      for (const { r, score } of ranked) {
        if (out.length >= ctx.limit) break;
        if (seenItems.has(r.item.value)) continue;
        try {
          new URL(r.website.value); // discard malformed website URLs
        } catch {
          continue;
        }
        seenItems.add(r.item.value);
        out.push({
          name: r.itemLabel.value,
          website: r.website.value,
          // Set from the query constraint itself (P17 = that country), not guessed.
          countryCode: cc,
          industry: null, // unknown — left to evidence/scoring
          description: r.desc?.value ?? null,
          buyerType: ctx.filters.buyerType || null,
          buyingSignal: null,
          sourceUrl: r.item.value, // the Wikidata item — traceable evidence
          sourceTitle: `Wikidata entry for ${r.itemLabel.value} (matched ${score}/${Math.max(terms.length, 1)} filter terms)`,
        });
      }
    }

    await ctx.recordUsage(this.name, calls);
    if (out.length === 0 && countryErrors.length > 0) {
      throw new Error(`Wikidata queries failed for all countries — ${countryErrors.join("; ")}`);
    }
    return out;
  }
}
