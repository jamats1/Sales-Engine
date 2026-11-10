/**
 * Award ingestion service (Stage 3a, design v2 §3–§4).
 *
 * Ingests one award notice (with any number of lots/winners) into
 * contract_awards + award_lots, resolves winning companies against the
 * global company registry (dedupe: domain → canonical name → create),
 * records the tender_winner role with evidence, and enqueues an
 * award_buyer_research task per resolved winner.
 *
 * Guarantees:
 *  - Idempotent: triple re-ingestion of the same notice produces zero
 *    duplicates (tiered identity + lot keys; drivers preserve resolution).
 *  - Multi-winner, multi-lot, multi-notice all supported.
 *  - Unresolved winners stay null — never guessed. Only a name that cannot
 *    be normalized counts as unresolved; database / infrastructure failures
 *    propagate and abort the run (visible + actionable, never swallowed).
 *  - No contract values, quantities or demand are invented; every record
 *    carries its source.
 *  - Free-first: no provider calls, $0 expenditure.
 */

import type { Repository, AwardLot, ContractAward, DemandClass } from "@/server/db/types";
import { normalizeCompanyName } from "@/server/normalize/name";
import { awardIdentityKey, awardLotKey, requirementIdentityKey } from "./identity";

export interface AwardLotInput {
  lotNumber?: string | null;
  title?: string | null;
  scope?: string | null;
  winnerNameRaw?: string | null;
  lotValue?: number | null;
  currency?: string | null;
  contractDuration?: string | null;
  awardedAt?: string | null;
  sourceId?: string | null;
}

export interface AwardNoticeInput {
  portal: string;
  portalAwardId?: string | null;
  noticeRef?: string | null;
  tenderId?: string | null;
  title: string;
  institution: string;
  countryCode?: string | null;
  totalValue?: number | null;
  currency?: string | null;
  publishedAt?: string | null;
  sourceId: string;
  raw?: Record<string, unknown>;
  lots: AwardLotInput[];
}

export type WinnerResolution = "existing_domain" | "existing_name" | "created_company" | "unresolved";

export interface IngestedLot {
  lot: AwardLot;
  created: boolean;
  resolution: WinnerResolution | "not_attempted";
}

export interface IngestResult {
  award: ContractAward;
  awardCreated: boolean;
  lots: IngestedLot[];
  researchTasksEnqueued: number;
}

const DOMAIN_RE = /(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}/i;

/** Resolve a published winner name to a company in the global registry.
 *  Dedupe order: embedded domain → canonical name+country → create new.
 *
 *  Returns null ONLY for the legitimate data-level case where the published
 *  name cannot be normalized to anything usable (empty/garbage string) —
 *  that winner stays unresolved. Database and infrastructure failures are
 *  NOT swallowed here; they propagate so the ingestion run fails visibly.
 *
 *  Every resolved winner (matched OR created) gets the tender_winner role
 *  upserted with the award source as evidence; the upsert is idempotent on
 *  (companyId, role, sourceId), so reruns never duplicate it. */
async function resolveWinnerCompany(
  repo: Repository,
  winnerNameRaw: string,
  countryCode: string | null,
  sourceId: string,
): Promise<{ companyId: string; resolution: Exclude<WinnerResolution, "unresolved"> } | null> {
  // 1. The published name embeds a domain (e.g. "Acme (acme.co.za)") — strongest signal.
  const domainMatch = winnerNameRaw.match(DOMAIN_RE);
  if (domainMatch) {
    const existing = await repo.findCompanyByDomain(domainMatch[0].toLowerCase());
    if (existing) {
      await repo.upsertCompanyRole({ companyId: existing.id, role: "tender_winner", sourceId });
      return { companyId: existing.id, resolution: "existing_domain" };
    }
  }
  // 2. Canonical name + country match against the registry.
  const canonical = normalizeCompanyName(winnerNameRaw);
  // Unresolvable name (empty or no alphanumeric content, e.g. "!!!") —
  // legitimate unresolved, not an error; never create a junk company row.
  if (!canonical || !/[a-z0-9]/.test(canonical)) return null;
  const existing = await repo.findCompanyByNameCountry(canonical, countryCode);
  if (existing) {
    await repo.upsertCompanyRole({ companyId: existing.id, role: "tender_winner", sourceId });
    return { companyId: existing.id, resolution: "existing_name" };
  }
  // 3. Create a new global company row — evidenced by the award source.
  const company = await repo.insertCompany({
    canonicalName: canonical,
    displayName: winnerNameRaw.trim(),
    normalizedDomain: domainMatch ? domainMatch[0].toLowerCase() : null,
    website: null, countryCode, industry: null, description: null,
    buyerType: null, buyingSignal: null,
  });
  // The winning role is a fact from the award notice — record with evidence.
  await repo.upsertCompanyRole({ companyId: company.id, role: "tender_winner", sourceId });
  return { companyId: company.id, resolution: "created_company" };
}

/** Ingest one award notice with its lots. Idempotent on reruns. */
export async function ingestAwardNotice(repo: Repository, input: AwardNoticeInput): Promise<IngestResult> {
  const identityKey = awardIdentityKey(input);
  const { award, created: awardCreated } = await repo.upsertContractAward({
    portal: input.portal,
    identityKey,
    portalAwardId: input.portalAwardId ?? null,
    noticeRef: input.noticeRef ?? null,
    tenderId: input.tenderId ?? null,
    title: input.title,
    institution: input.institution,
    countryCode: input.countryCode ?? null,
    totalValue: input.totalValue ?? null,
    currency: input.currency ?? null,
    publishedAt: input.publishedAt ?? null,
    sourceId: input.sourceId,
    raw: input.raw ?? {},
  });

  const lots: IngestedLot[] = [];
  let researchTasksEnqueued = 0;

  for (const lotInput of input.lots) {
    const lotKey = awardLotKey(lotInput);
    let winnerCompanyId: string | null = null;
    let resolution: IngestedLot["resolution"] = "not_attempted";

    if (lotInput.winnerNameRaw?.trim()) {
      // No broad catch: a name that cannot be normalized returns null
      // (legitimate unresolved); database / infrastructure failures throw
      // and abort the run so they are visible and actionable.
      const resolved = await resolveWinnerCompany(
        repo, lotInput.winnerNameRaw, input.countryCode ?? null, input.sourceId,
      );
      if (resolved) {
        winnerCompanyId = resolved.companyId;
        resolution = resolved.resolution;
      } else {
        resolution = "unresolved";
      }
    } else {
      resolution = "unresolved"; // winner not published → stays null, never guessed
    }

    const { lot, created } = await repo.upsertAwardLot({
      awardId: award.id,
      lotKey,
      lotNumber: lotInput.lotNumber ?? null,
      title: lotInput.title ?? null,
      scope: lotInput.scope ?? null,
      winnerCompanyId,
      winnerNameRaw: lotInput.winnerNameRaw ?? null,
      lotValue: lotInput.lotValue ?? null,
      currency: lotInput.currency ?? null,
      contractDuration: lotInput.contractDuration ?? null,
      awardedAt: lotInput.awardedAt ?? null,
      sourceId: lotInput.sourceId ?? input.sourceId,
    });

    // The driver preserves an existing resolution on update; only resolve
    // lots that are still unresolved.
    let effectiveWinner = lot.winnerCompanyId;
    if (!effectiveWinner && winnerCompanyId) {
      await repo.resolveAwardWinner(lot.id, winnerCompanyId);
      effectiveWinner = winnerCompanyId;
    }

    // Award-triggered buyer research: one task per lot (dedupe built in).
    if (effectiveWinner) {
      const { created: taskCreated } = await repo.enqueueResearchTask({
        kind: "award_buyer_research",
        companyId: effectiveWinner,
        awardLotId: lot.id,
        payload: {
          awardId: award.id, portal: award.portal, institution: award.institution,
          winnerNameRaw: lotInput.winnerNameRaw ?? null,
        },
      });
      if (taskCreated) researchTasksEnqueued++;
    }

    lots.push({ lot: { ...lot, winnerCompanyId: effectiveWinner }, created, resolution });
  }

  return { award, awardCreated, lots, researchTasksEnqueued };
}

/** Record a product requirement arising from an award lot (route A demand)
 *  or independent research (route B). Rerun-safe via identity key. */
export async function recordProductRequirement(
  repo: Repository,
  input: {
    buyerCompanyId: string;
    awardLotId?: string | null;
    categorySlug: string;
    description: string;
    specifications?: Record<string, unknown>;
    quantity?: number | null;
    unit?: string | null;
    targetPrice?: number | null;
    currency?: string | null;
    targetDeliveryDate?: string | null;
    demandClass: DemandClass;
    sourceId: string;
  },
) {
  const identityKey = requirementIdentityKey({
    buyerCompanyId: input.buyerCompanyId,
    categorySlug: input.categorySlug,
    description: input.description,
    awardLotId: input.awardLotId ?? null,
  });
  return repo.upsertProductRequirement({
    identityKey,
    buyerCompanyId: input.buyerCompanyId,
    awardLotId: input.awardLotId ?? null,
    categorySlug: input.categorySlug,
    description: input.description,
    specifications: input.specifications ?? {},
    quantity: input.quantity ?? null,
    unit: input.unit ?? null,
    targetPrice: input.targetPrice ?? null,
    currency: input.currency ?? null,
    targetDeliveryDate: input.targetDeliveryDate ?? null,
    demandClass: input.demandClass,
    sourceId: input.sourceId,
  });
}
