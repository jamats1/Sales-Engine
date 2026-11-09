/**
 * GDELT 2.0 buying-signal monitor (Phase E2). Free DOC API, no key:
 *   https://api.gdeltproject.org/api/v2/doc/doc?query=...&mode=artlist&format=json
 * Terms: max 1 request per 5 seconds — enforced by spacing requests 6s.
 *
 * For each monitored company we issue ONE query combining expansion /
 * investment / procurement themes, then classify each returned article into
 * a signal category from its title. Articles that match no category are
 * discarded — no signals from unsupported assumptions.
 *
 * Dedupe: the article URL is the signal's source. Source rows are GLOBAL —
 * an existing row is reused, never re-inserted. Duplicate detection is per
 * (brand, company, source, category) via createSignal, so Soley and Huanda
 * each receive their own signal from the same article while reruns within
 * one brand stay idempotent.
 * Expiry: signals expire 90 days after detection (news staleness), or on
 * the tender closing date for tender signals (handled in the tender router).
 */
import type { Brand, Repository, SignalCategory } from "@/server/db/types";
import type { FetchJson } from "@/server/tenders/types";

const GDELT_DOC_API = "https://api.gdeltproject.org/api/v2/doc/doc";
const MIN_INTERVAL_MS = 6000; // GDELT fair-use: ≤1 request per 5s
const SIGNAL_TTL_DAYS = 90;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Process-wide GDELT request gate: a promise chain serializes every fetch
 * and enforces the minimum start-to-start interval, so two monitor runs
 * executing concurrently in this process cannot bypass the provider's
 * rate limit. (Cross-process limiting is the scheduler's responsibility.)
 */
let gdeltChain: Promise<unknown> = Promise.resolve();
let gdeltLastStart = 0;

export function gdeltRateLimited<T>(fn: () => Promise<T>, minIntervalMs = MIN_INTERVAL_MS): Promise<T> {
  const run = gdeltChain.then(async () => {
    const wait = minIntervalMs - (Date.now() - gdeltLastStart);
    if (wait > 0) await sleep(wait);
    gdeltLastStart = Date.now();
    return fn();
  });
  gdeltChain = run.catch(() => undefined);
  return run;
}

const QUERY_THEMES =
  '(expansion OR "new factory" OR "new plant" OR "new branch" OR "distribution center" OR investment OR "contract award" OR tender OR procurement OR sourcing OR import)';

interface GdeltArticle {
  url?: string;
  title?: string;
  seendate?: string; // e.g. "20261109T103000Z"
  domain?: string;
  language?: string;
  sourcecountry?: string;
}

/** Title-keyword → signal category. Order matters: first hit wins.
 *  Procurement intent outranks generic sector words — "issues tender for
 *  road upgrades" is a tender signal, not an infrastructure signal. */
const CATEGORY_RULES: [RegExp, SignalCategory][] = [
  [/\btender|procurement|request for (bid|proposal|quotation)|\bbid\b/i, "government_tender"],
  [/\bcontract award|awarded|contract\b/i, "private_procurement"],
  [/\bfactor(y|ies)|manufacturing plant|production plant|new plant\b/i, "factory_construction"],
  [/\bexpansion|expand(s|ing)?|capacity\b/i, "manufacturing_expansion"],
  [/\bimport|sourcing|supplier|supply chain\b/i, "import_sourcing"],
  [/\bdistribution (center|centre)|warehouse|logistics\b/i, "distribution_agreement"],
  [/\bnew store|retail|branch|outlet\b/i, "retail_expansion"],
  [/\bnew (product|brand)|launch\b/i, "product_launch"],
  [/\binfrastructure|road|railway|bridge|dam|port\b/i, "infrastructure_project"],
  [/\binvest(ment|s|ing)?\b/i, "infrastructure_project"],
];

export function classifyArticle(title: string): SignalCategory | null {
  for (const [re, cat] of CATEGORY_RULES) {
    if (re.test(title)) return cat;
  }
  return null;
}

export function parseGdeltDate(seendate: string | undefined): string | null {
  const m = seendate?.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z?$/);
  if (!m) return null;
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`;
}

export interface GdeltMonitorOptions {
  fetchJson?: FetchJson;
  /** Max companies to monitor this run (each costs one API request). */
  companyLimit?: number;
  maxArticlesPerCompany?: number;
  /** Override the minimum request interval (tests only; production default 6s). */
  minIntervalMs?: number;
}

export interface GdeltMonitorSummary {
  companiesMonitored: number;
  articlesSeen: number;
  signalsCreated: number;
  duplicatesSkipped: number;
  unclassified: number;
  errors: number;
}

export async function runGdeltMonitor(
  repo: Repository,
  brand: Brand,
  opts: GdeltMonitorOptions = {},
): Promise<GdeltMonitorSummary> {
  const { defaultFetchJson } = await import("@/server/tenders/router");
  const fetchJson = opts.fetchJson ?? defaultFetchJson;
  const companyLimit = Math.min(opts.companyLimit ?? 10, 50);
  const maxArticles = Math.min(opts.maxArticlesPerCompany ?? 10, 50);

  const summary: GdeltMonitorSummary = {
    companiesMonitored: 0, articlesSeen: 0, signalsCreated: 0,
    duplicatesSkipped: 0, unclassified: 0, errors: 0,
  };

  // Highest-scoring active prospects first — they matter most.
  const { items: companies } = await repo.listBrandCompanies(brand.id, {
    sort: "fit", dir: "desc", limit: companyLimit, offset: 0,
  });
  for (const company of companies) {
    const query = `"${company.displayName.replace(/"/g, "")}" ${QUERY_THEMES}`;
    const url = `${GDELT_DOC_API}?query=${encodeURIComponent(query)}&mode=artlist&maxrecords=${maxArticles}&format=json`;
    const tCall = Date.now();
    try {
      const res = (await gdeltRateLimited(() => fetchJson(url), opts.minIntervalMs)) as { articles?: GdeltArticle[] };
      summary.companiesMonitored += 1;
      for (const article of res.articles ?? []) {
        if (!article.url || !article.title) continue;
        summary.articlesSeen += 1;
        const category = classifyArticle(article.title);
        if (!category) { summary.unclassified += 1; continue; }

        // Source rows are global: reuse an existing one (another brand may
        // have processed this article) — duplicate detection happens per
        // (brand, company, source, category) in createSignal below.
        const source = (await repo.findSourceByUrl(article.url)) ?? await repo.insertSource({
          provider: "gdelt",
          sourceUrl: article.url,
          title: article.title,
          sourceType: "news_article",
          usageRights: "public news index (GDELT)",
          jobId: null,
        });
        const publishedAt = parseGdeltDate(article.seendate);
        const sig = await repo.createSignal({
          brandId: brand.id, companyId: company.id, icpSegmentId: null,
          category,
          description: article.title,
          sourceId: source.id,
          publishedAt,
          confidence: "medium",
          commercialRelevance: `GDELT news signal (${article.domain ?? "unknown outlet"})`,
          recommendedAction: "Review the article and assess commercial impact",
          expiresAt: new Date(Date.now() + SIGNAL_TTL_DAYS * 86400000).toISOString(),
        });
        if (sig.created) summary.signalsCreated += 1;
        else summary.duplicatesSkipped += 1;
      }
      await repo.recordProviderAttempt({
        brandId: brand.id, companyId: company.id, provider: "gdelt", operation: "search",
        status: "success", error: null, calls: 1, costCents: 0,
        results: res.articles?.length ?? 0, durationMs: Date.now() - tCall, detail: {},
      });
    } catch (err) {
      summary.errors += 1;
      await repo.recordProviderAttempt({
        brandId: brand.id, companyId: company.id, provider: "gdelt", operation: "search",
        status: "failed", error: err instanceof Error ? err.message.slice(0, 300) : String(err),
        calls: 1, costCents: 0, results: 0, durationMs: Date.now() - tCall, detail: {},
      });
    }
  }

  await repo.expireStaleSignals();
  await repo.insertAuditEvent({
    actorId: null, brandId: brand.id, entity: "signal_monitor", entityId: null,
    action: "run", metadata: { ...summary },
  });
  return summary;
}
