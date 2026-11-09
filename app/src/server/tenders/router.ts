/**
 * Tender discovery router (Phase E1). Mirrors the Phase D contact-router
 * policy: free providers by default, every outcome recorded in
 * provider_attempts, no provider failure stops the pipeline.
 *
 * For each raw tender:
 *   1. upsert the tender (dedupe by portal id / ref+entity; lifecycle
 *      changes land in tender_events)
 *   2. store document links (only URLs verified to work)
 *   3. match the procuring entity to an existing company; medium/high
 *      relevance tenders from unknown issuers create a research-candidate
 *      company (needs_review) with the tender as evidence
 *   4. score per-brand relevance (configurable profiles) and persist it
 *   5. high/medium relevance tenders raise a government_tender signal on
 *      the issuer company
 */
import type { Brand, Repository } from "@/server/db/types";
import { normalizeCompanyName } from "@/server/normalize/name";
import { matchTender, SOLEY_TENDER_PROFILE, HUANDA_TENDER_PROFILE } from "./relevance";
import { ETendersZAProvider } from "./providers/etenders-za";
import { TendersKEProvider } from "./providers/tenders-ke";
import type { FetchJson, TenderProvider } from "./types";

export interface TenderDiscoveryOptions {
  providers?: TenderProvider[];
  maxRecordsPerProvider?: number;
  fetchJson?: FetchJson;
}

export interface TenderDiscoverySummary {
  providersUsed: string[];
  providersSkipped: { provider: string; reason: string }[];
  tendersFetched: number;
  tendersCreated: number;
  tendersUpdated: number;
  relevant: number;
  companiesMatched: number;
  companiesCreated: number;
  signalsCreated: number;
  documentsStored: number;
  errors: number;
}

/** Default JSON fetcher: browser-identified, `HTTP <status>` errors. */
export const defaultFetchJson: FetchJson = async (url) => {
  const res = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
      Accept: "application/json",
    },
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
};

export function getTenderProviders(): TenderProvider[] {
  return [new ETendersZAProvider(), new TendersKEProvider()];
}

function brandProfile(brand: Brand) {
  return brand.slug === "huanda-shop" ? HUANDA_TENDER_PROFILE : SOLEY_TENDER_PROFILE;
}

export function brandCountries(brand: Brand): string[] {
  const cfg = brand.targetConfig as { countries?: string[] } | null;
  return cfg?.countries ?? [];
}

export async function runTenderDiscovery(
  repo: Repository,
  brand: Brand,
  opts: TenderDiscoveryOptions = {},
): Promise<TenderDiscoverySummary> {
  const providers = opts.providers ?? getTenderProviders();
  const maxRecords = Math.min(opts.maxRecordsPerProvider ?? 100, 500);
  const fetchJson = opts.fetchJson ?? defaultFetchJson;
  const profile = brandProfile(brand);

  const summary: TenderDiscoverySummary = {
    providersUsed: [], providersSkipped: [], tendersFetched: 0, tendersCreated: 0,
    tendersUpdated: 0, relevant: 0, companiesMatched: 0, companiesCreated: 0,
    signalsCreated: 0, documentsStored: 0, errors: 0,
  };

  const settings = new Map((await repo.listProviderSettings()).map((s) => [s.provider, s]));
  const startedAt = Date.now();

  for (const provider of providers) {
    const s = settings.get(provider.name);
    if (!s) { summary.providersSkipped.push({ provider: provider.name, reason: "no settings row" }); continue; }
    if (!s.enabled) { summary.providersSkipped.push({ provider: provider.name, reason: "disabled by admin" }); continue; }
    if (!provider.isConfigured()) {
      summary.providersSkipped.push({ provider: provider.name, reason: provider.setupHint() ?? "not configured" });
      continue;
    }

    const t0 = Date.now();
    try {
      const raw = await provider.fetchTenders({ fetchJson, maxRecords });
      summary.providersUsed.push(provider.name);
      summary.tendersFetched += raw.length;

      for (const r of raw) {
        const match = matchTender({ title: r.title, description: r.description, category: r.category }, profile);

        // Company matching on the normalized issuer name (exact canonical
        // match only — fuzzy guessing would corrupt attribution).
        const canonical = normalizeCompanyName(r.procuringEntity);
        let company = await repo.findCompanyByNameCountry(canonical, r.countryCode);
        if (company) {
          summary.companiesMatched += 1;
        } else if (match.relevance && match.relevance !== "low") {
          // Unknown issuer of a relevant tender → research candidate.
          company = await repo.insertCompany({
            canonicalName: canonical, displayName: r.procuringEntity,
            normalizedDomain: null, website: null,
            countryCode: r.countryCode, industry: "Public procurement",
            description: `Tender issuer discovered via ${provider.label}`,
            buyerType: "government", buyingSignal: null,
          });
          await repo.upsertBrandCompany({
            brandId: brand.id, companyId: company.id, status: "needs_review",
            fitScore: null, confidence: null, scoreExplanation: null,
            flags: ["tender_issuer"], notes: null,
          });
          summary.companiesCreated += 1;
        }

        const { tender, created } = await repo.upsertTender({
          portal: provider.portal,
          portalTenderId: r.portalTenderId,
          tenderRef: r.tenderRef, ocid: r.ocid, title: r.title, description: r.description,
          procuringEntity: r.procuringEntity, companyId: company?.id ?? null,
          countryCode: r.countryCode, province: r.province, category: r.category,
          procurementType: r.procurementType, status: r.status,
          publishedAt: r.publishedAt, closingAt: r.closingAt,
          estimatedValue: r.estimatedValue, currency: r.currency, tenderUrl: r.tenderUrl,
          contactName: r.contactName, contactEmail: r.contactEmail, contactPhone: r.contactPhone,
        });
        if (created) summary.tendersCreated += 1; else summary.tendersUpdated += 1;

        for (const d of r.documents) {
          await repo.insertTenderDocument({ tenderId: tender.id, fileName: d.fileName, url: d.url });
          summary.documentsStored += 1;
        }

        // Per-brand relevance is persisted for every tender so the
        // dashboard can explain non-relevance too (null = not relevant).
        await repo.upsertTenderRelevance({
          tenderId: tender.id, brandId: brand.id,
          matchedCategories: match.matchedCategories, matchedKeywords: match.matchedKeywords,
          relevance: match.relevance, explanation: match.explanation, status: "new",
        });
        if (match.relevance) summary.relevant += 1;

        // Evidence + signal for relevant tenders with a linked company.
        // The source is the tender's deterministic portal URL; reusing an
        // existing source row makes reruns idempotent (signal unique key).
        if (match.relevance && match.relevance !== "low" && company) {
          const evidenceUrl = provider.evidenceUrl(r) ?? r.tenderUrl;
          const existingSource = evidenceUrl ? await repo.findSourceByUrl(evidenceUrl) : null;
          const source = existingSource ?? await repo.insertSource({
            provider: provider.name,
            sourceUrl: evidenceUrl,
            title: r.title,
            sourceType: "tender_portal",
            usageRights: "public tender notice",
            jobId: null,
          });
          // Evidence is written once per tender — reruns reuse the source.
          if (!existingSource) {
            await repo.insertEvidence({
              companyId: company.id, sourceId: source.id,
              claimType: "tender_issued",
              claimText: `${r.procuringEntity} published tender ${r.tenderRef ?? r.portalTenderId}: ${r.title}` +
                (r.closingAt ? ` (closes ${r.closingAt.slice(0, 10)})` : ""),
              excerpt: r.description, observedAt: new Date().toISOString(),
              confidence: match.relevance === "high" ? 90 : 70,
            });
          }
          const bc = await repo.getBrandCompany(brand.id, company.id);
          if (bc) {
            const sig = await repo.createSignal({
              brandId: brand.id, companyId: company.id, icpSegmentId: null,
              category: "government_tender",
              description: `Live tender: ${r.title}` +
                (r.closingAt ? ` — closes ${r.closingAt.slice(0, 10)}` : ""),
              sourceId: source.id,
              publishedAt: r.publishedAt,
              confidence: match.relevance,
              commercialRelevance: match.explanation,
              recommendedAction: r.closingAt && new Date(r.closingAt).getTime() - Date.now() < 14 * 86400000
                ? "Closing soon — assess bid feasibility immediately"
                : "Assess product fit and prepare supplier registration",
              expiresAt: r.closingAt ?? new Date(Date.now() + 90 * 86400000).toISOString(),
            });
            if (sig.created) summary.signalsCreated += 1;
          }
        }
      }

      await repo.recordProviderAttempt({
        brandId: brand.id, companyId: null, provider: provider.name, operation: "search",
        status: "success", error: null, calls: 1, costCents: 0, results: raw.length,
        durationMs: Date.now() - t0, detail: { maxRecords },
      });
    } catch (err) {
      summary.errors += 1;
      summary.providersSkipped.push({
        provider: provider.name,
        reason: err instanceof Error ? err.message.slice(0, 200) : String(err),
      });
      await repo.recordProviderAttempt({
        brandId: brand.id, companyId: null, provider: provider.name, operation: "search",
        status: "failed", error: err instanceof Error ? err.message.slice(0, 300) : String(err),
        calls: 1, costCents: 0, results: 0, durationMs: Date.now() - t0, detail: {},
      });
    }
  }

  await repo.insertAuditEvent({
    actorId: null, brandId: brand.id, entity: "tender_discovery", entityId: null,
    action: "run",
    metadata: { ...summary, durationMs: Date.now() - startedAt },
  });
  return summary;
}
