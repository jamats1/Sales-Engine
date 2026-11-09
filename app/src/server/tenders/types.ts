/**
 * Phase E tender discovery — provider contract. A TenderProvider reads a
 * public procurement portal and yields normalized raw tenders. Providers
 * never write to the database; the router (router.ts) owns persistence,
 * dedupe, company matching and relevance assessment.
 */

export interface RawTenderDocument {
  fileName: string | null;
  url: string;
}

export interface RawTender {
  /** Id of the tender inside the source portal (stable). */
  portalTenderId: string;
  tenderRef: string | null;
  ocid: string | null;
  title: string;
  description: string | null;
  procuringEntity: string;
  countryCode: string | null;
  province: string | null;
  category: string | null;
  procurementType: string | null;
  /** Portal-native status, lower-cased: published | closed | awarded | cancelled. */
  status: string;
  publishedAt: string | null;
  closingAt: string | null;
  estimatedValue: number | null;
  currency: string | null;
  /** Official per-tender URL when one verifiably exists; otherwise null. */
  tenderUrl: string | null;
  /** Only when explicitly published on the portal. */
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  documents: RawTenderDocument[];
}

/**
 * Fetches a URL and parses JSON. On a non-2xx response it MUST reject with
 * an Error whose message starts with `HTTP <status>` (providers rely on
 * this for 429 backoff).
 */
export type FetchJson = (url: string) => Promise<unknown>;

export interface TenderFetchContext {
  fetchJson: FetchJson;
  /** Hard cap on records per provider run (synchronous dev runs). */
  maxRecords: number;
}

export interface TenderProvider {
  readonly name: string;
  readonly label: string;
  readonly portal: string;
  isConfigured(): boolean;
  setupHint(): string | null;
  fetchTenders(ctx: TenderFetchContext): Promise<RawTender[]>;
  /**
   * Deterministic, genuine public URL identifying this tender in the portal
   * (detail page when one exists, otherwise the portal's own search
   * endpoint scoped to its reference). Used for evidence + signal dedupe.
   */
  evidenceUrl(t: RawTender): string | null;
}
