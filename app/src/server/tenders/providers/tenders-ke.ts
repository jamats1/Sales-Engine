import type { RawTender, TenderFetchContext, TenderProvider } from "../types";

/**
 * PPIP Kenya — https://tenders.go.ke (Public Procurement Information Portal).
 *
 * Uses the public JSON API that powers the portal's own tender pages:
 *   GET /api/active-tenders?page=N     (Laravel paginator)
 *   GET /api/tender/{id}               (detail; documents)
 * robots.txt allows all (`Disallow:` empty). The API is throttled
 * (HTTP 429 "Too Many Attempts"), so requests are spaced ~6s apart and a
 * 429 response triggers one 70s backoff retry before the page is skipped.
 *
 * Per-tender page URLs follow the verified public route /tenders/{id}.
 */

const BASE = "https://tenders.go.ke";
const DELAY_MS = 6000;
const BACKOFF_MS = 70000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface KeTenderRow {
  id: number;
  ocid?: string | null;
  title?: string | null;
  tender_ref?: string | null;
  description?: string | null;
  published_at?: string | null;
  close_at?: string | null;
  status_id?: number | null;
  pe?: { name?: string | null } | null;
  pe_id?: number | null;
  pe_name?: string | null;
  created_by?: {
    name?: string | null;
    email?: string | null;
    phone?: string | null;
    pe?: { name?: string | null } | null;
  } | null;
  procurement_method?: { name?: string | null } | null;
  procurement_category?: { name?: string | null } | null;
}

export class TendersKEProvider implements TenderProvider {
  readonly name = "tenders_ke";
  readonly label = "PPIP Kenya";
  readonly portal = "tenders_ke";

  isConfigured(): boolean {
    return true;
  }
  setupHint(): string | null {
    return null;
  }

  evidenceUrl(t: RawTender): string | null {
    return t.tenderUrl; // verified public /tenders/{id} route
  }

  async fetchTenders(ctx: TenderFetchContext): Promise<RawTender[]> {
    const out: RawTender[] = [];
    let page = 1;
    let lastPage = Infinity;
    while (out.length < ctx.maxRecords && page <= lastPage) {
      const url = `${BASE}/api/active-tenders?page=${page}`;
      let res: { current_page?: number; last_page?: number; data?: KeTenderRow[] };
      try {
        res = (await ctx.fetchJson(url)) as typeof res;
      } catch (err) {
        // One polite backoff on throttle, then give up this run.
        if (err instanceof Error && err.message.startsWith("HTTP 429")) {
          await sleep(BACKOFF_MS);
          res = (await ctx.fetchJson(url)) as typeof res;
        } else {
          throw err;
        }
      }
      lastPage = res.last_page ?? page;
      const rows = res.data ?? [];
      if (rows.length === 0) break;
      for (const r of rows) {
        out.push(mapRow(r));
        if (out.length >= ctx.maxRecords) break;
      }
      page += 1;
      if (out.length < ctx.maxRecords && page <= lastPage) await sleep(DELAY_MS);
    }
    return out;
  }
}

function mapRow(r: KeTenderRow): RawTender {
  const entity = r.pe?.name ?? r.pe_name ?? r.created_by?.pe?.name ?? null;
  const title = (r.title ?? "").replace(/\s+/g, " ").trim();
  return {
    portalTenderId: String(r.id),
    tenderRef: r.tender_ref ?? null,
    ocid: r.ocid ?? null,
    title: title || `Tender ${r.tender_ref ?? r.id}`,
    description: r.description ?? null,
    procuringEntity: entity?.replace(/\s+/g, " ").trim() || "Unknown procuring entity",
    countryCode: "KE",
    province: null,
    category: r.procurement_category?.name ?? null,
    procurementType: r.procurement_method?.name ?? null,
    status: "published", // /api/active-tenders only lists active notices
    publishedAt: r.published_at ?? null,
    closingAt: r.close_at ?? null,
    estimatedValue: null,
    currency: "KES",
    tenderUrl: `${BASE}/tenders/${r.id}`,
    contactName: r.created_by?.name ?? null,
    contactEmail: r.created_by?.email ?? null,
    contactPhone: r.created_by?.phone ?? null,
    documents: [], // detail endpoint exists but doubles request volume; skipped at list level
  };
}
