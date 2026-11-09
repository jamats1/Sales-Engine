import type { RawTender, TenderFetchContext, TenderProvider } from "../types";

/**
 * eTenders South Africa (National Treasury) — https://www.etenders.gov.za
 *
 * Uses the public JSON endpoint that powers the portal's own "Currently
 * Advertised" DataTable:
 *   GET /Home/PaginatedTenderOpportunities?draw=1&start=0&length=50&status=1
 * (status=1 → published/advertised). No key, no auth. No robots.txt is
 * published by the site; we throttle conservatively (1 request / 2s).
 *
 * The portal exposes no verifiable per-tender detail URL (the candidate
 * detail routes 404/empty), so tenderUrl stays null and the listing
 * endpoint is recorded as the evidence source.
 */

const BASE = "https://www.etenders.gov.za";
const PAGE = 50;
const DELAY_MS = 2000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface ETendersRow {
  id: number;
  tender_No?: string | null;
  description?: string | null;
  category?: string | null;
  type?: string | null;
  organ_of_State?: string | null;
  status?: string | null;
  closing_Date?: string | null;
  date_Published?: string | null;
  contactPerson?: string | null;
  email?: string | null;
  telephone?: string | null;
  province?: string | null;
  supportDocument?: { fileName?: string | null; supportDocumentID?: string | null }[] | null;
}

export class ETendersZAProvider implements TenderProvider {
  readonly name = "etenders_za";
  readonly label = "eTenders South Africa";
  readonly portal = "etenders_za";

  isConfigured(): boolean {
    return true; // public endpoint, no key
  }
  setupHint(): string | null {
    return null;
  }

  evidenceUrl(t: RawTender): string | null {
    // The portal's own public JSON search endpoint, scoped to the tender's
    // reference number — a real URL that returns this record.
    if (t.tenderRef) {
      return `${BASE}/Home/SearchTender?tenderName=${encodeURIComponent(t.tenderRef)}`;
    }
    return null;
  }

  async fetchTenders(ctx: TenderFetchContext): Promise<RawTender[]> {
    const out: RawTender[] = [];
    let start = 0;
    let total = Infinity;
    while (out.length < ctx.maxRecords && start < total) {
      const url = `${BASE}/Home/PaginatedTenderOpportunities?draw=1&start=${start}&length=${PAGE}&status=1`;
      const res = (await ctx.fetchJson(url)) as {
        recordsTotal?: number;
        data?: ETendersRow[];
      };
      total = res.recordsTotal ?? 0;
      const rows = res.data ?? [];
      if (rows.length === 0) break;
      for (const r of rows) {
        out.push(mapRow(r));
        if (out.length >= ctx.maxRecords) break;
      }
      start += PAGE;
      if (out.length < ctx.maxRecords && start < total) await sleep(DELAY_MS);
    }
    return out;
  }
}

function mapRow(r: ETendersRow): RawTender {
  const desc = (r.description ?? "").replace(/\s+/g, " ").trim();
  const status = (r.status ?? "published").toLowerCase();
  return {
    portalTenderId: String(r.id),
    tenderRef: r.tender_No?.replace(/\s+/g, " ").trim() || null,
    ocid: null,
    title: desc.slice(0, 250) || `Tender ${r.tender_No ?? r.id}`,
    description: desc || null,
    procuringEntity: (r.organ_of_State ?? "").replace(/\s+/g, " ").trim() || "Unknown organ of state",
    countryCode: "ZA",
    province: r.province ?? null,
    category: r.category ?? null,
    procurementType: r.type ?? null,
    status: status === "published" ? "published" : status,
    publishedAt: r.date_Published ?? null,
    closingAt: r.closing_Date ?? null,
    estimatedValue: null, // not published in the listing feed
    currency: null,
    tenderUrl: null, // no verifiable per-tender public URL
    contactName: r.contactPerson && r.contactPerson !== "N/A" ? r.contactPerson : null,
    contactEmail: r.email && r.email !== "N/A" ? r.email : null,
    contactPhone: r.telephone && r.telephone !== "N/A" ? r.telephone : null,
    // The listing publishes document file names, but no working public
    // download URL could be verified (DownloadSpec 404s for these GUIDs) —
    // so no document rows are stored rather than fabricating links.
    documents: [],
  };
}
