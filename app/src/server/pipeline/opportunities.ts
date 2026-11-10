/**
 * Commercial opportunity pipeline service (Stage 3b, design v2 §6–§9).
 *
 * Guarantees:
 *  - Two routes, one pipeline: route A (contract_driven from an award lot)
 *    and route B (independent_demand) produce identical row shapes.
 *  - One opportunity per brand per requirement (dedupe on reruns).
 *  - Demand integrity: pipeline creation NEVER copies award/lot values into
 *    estimated_value; estimated_value requires value_basis (service + DB
 *    CHECK); 'confirmed' demand requires an RFQ row or a sourced buyer
 *    statement — inference alone can never confirm.
 *  - Human-gated: stage and demand-class transitions set human_decision_at
 *    and log opportunity_events; nothing auto-approves.
 *  - $0 spend, no providers, no email.
 */

import type {
  Brand, CommercialOpportunity, DemandClass, OpportunityOrigin,
  OpportunityStage, ProductRequirement, Repository, ValueBasis,
} from "@/server/db/types";
import {
  computeCommercialScore, DEFAULT_COMMERCIAL_WEIGHTS,
  type CommercialScoreInput, type CommercialScoreResult,
} from "./scoring";

export class PipelineError extends Error {}

/** Resolve the effective commercial weights for a brand (per-brand override). */
export function commercialWeightsFor(brand: Brand) {
  return { ...DEFAULT_COMMERCIAL_WEIGHTS, ...(brand.scoringConfig.commercial ?? {}) };
}

/** Create (or return the existing) opportunity for a product requirement.
 *  Route A: pass awardLotId → origin 'contract_driven'.
 *  Route B: awardLotId null → origin 'independent_demand'.
 *  estimated_value stays NULL — award/contract values never flow in (§6). */
export async function createOpportunityForRequirement(
  repo: Repository,
  brand: Brand,
  requirement: ProductRequirement,
  opts?: { nextAction?: string | null; actorId?: string | null },
): Promise<{ opportunity: CommercialOpportunity; created: boolean }> {
  const existing = await repo.findOpportunityByRequirement(brand.id, requirement.id);
  if (existing) return { opportunity: existing, created: false };

  const origin: OpportunityOrigin = requirement.awardLotId
    ? "contract_driven" : "independent_demand";
  const opportunity = await repo.createOpportunity({
    brandId: brand.id,
    buyerCompanyId: requirement.buyerCompanyId,
    requirementId: requirement.id,
    awardLotId: requirement.awardLotId,
    registrationOpportunityId: null,
    primaryContactId: null,
    origin,
    stage: "discovered",
    demandClass: requirement.demandClass,
    estimatedValue: null,          // guard: never from award/lot values
    currency: requirement.currency,
    valueBasis: null,
    estimatedQuantity: null,       // not copied — re-evidenced at RFQ time
    targetDeliveryDate: requirement.targetDeliveryDate,
    nextAction: opts?.nextAction ?? "Research buyer and qualify demand",
    ownerUserId: null,
  });
  await repo.recordOpportunityEvent({
    opportunityId: opportunity.id, brandId: brand.id,
    field: "created", oldValue: null, newValue: origin,
    actorId: opts?.actorId ?? null,
  });
  return { opportunity, created: true };
}

/** Create a manual opportunity not tied to a requirement. */
export async function createManualOpportunity(
  repo: Repository,
  brand: Brand,
  input: {
    buyerCompanyId: string;
    origin?: OpportunityOrigin;   // 'manual' | 'vendor_registration'
    registrationOpportunityId?: string | null;
    demandClass?: DemandClass;
    nextAction?: string | null;
    actorId?: string | null;
  },
): Promise<CommercialOpportunity> {
  const origin = input.origin ?? "manual";
  if (origin === "contract_driven" || origin === "independent_demand") {
    throw new PipelineError(`${origin} opportunities must be created from a requirement`);
  }
  const opportunity = await repo.createOpportunity({
    brandId: brand.id,
    buyerCompanyId: input.buyerCompanyId,
    requirementId: null,
    awardLotId: null,
    registrationOpportunityId: input.registrationOpportunityId ?? null,
    primaryContactId: null,
    origin,
    stage: "discovered",
    demandClass: input.demandClass ?? "potential",
    estimatedValue: null, currency: null, valueBasis: null,
    estimatedQuantity: null, targetDeliveryDate: null,
    nextAction: input.nextAction ?? "Research buyer",
    ownerUserId: null,
  });
  await repo.recordOpportunityEvent({
    opportunityId: opportunity.id, brandId: brand.id,
    field: "created", oldValue: null, newValue: origin,
    actorId: input.actorId ?? null,
  });
  return opportunity;
}

/** Human-gated stage transition: sets human_decision_at + logs an event. */
export async function transitionStage(
  repo: Repository,
  brandId: string,
  opportunityId: string,
  stage: OpportunityStage,
  actorId: string | null,
): Promise<CommercialOpportunity> {
  const current = await repo.getOpportunity(brandId, opportunityId);
  if (!current) throw new PipelineError("opportunity not found");
  if (current.stage === stage) return current;
  const updated = await repo.updateOpportunity(brandId, opportunityId, {
    stage, humanDecisionAt: new Date().toISOString(),
  });
  await repo.recordOpportunityEvent({
    opportunityId, brandId, field: "stage",
    oldValue: current.stage, newValue: stage, actorId,
  });
  return updated!;
}

/** Demand-class reclassification — evidence-gated (§6).
 *  'confirmed' requires an actual RFQ id or a sourced buyer statement.
 *  Anything else requires a reason recorded in the event log. */
export async function setDemandClass(
  repo: Repository,
  brandId: string,
  opportunityId: string,
  demandClass: DemandClass,
  evidence: { rfqId?: string; sourceId?: string; reason: string },
  actorId: string | null,
): Promise<CommercialOpportunity> {
  const current = await repo.getOpportunity(brandId, opportunityId);
  if (!current) throw new PipelineError("opportunity not found");
  if (demandClass === "confirmed" && !evidence.rfqId && !evidence.sourceId) {
    throw new PipelineError(
      "demand_class 'confirmed' requires an RFQ or a sourced buyer statement",
    );
  }
  if (current.demandClass === demandClass) return current;
  const updated = await repo.updateOpportunity(brandId, opportunityId, {
    demandClass, humanDecisionAt: new Date().toISOString(),
  });
  await repo.recordOpportunityEvent({
    opportunityId, brandId, field: "demand_class",
    oldValue: current.demandClass,
    newValue: `${demandClass} (${evidence.reason}${evidence.rfqId ? `; rfq:${evidence.rfqId}` : ""}${evidence.sourceId ? `; source:${evidence.sourceId}` : ""})`,
    actorId,
  });
  return updated!;
}

/** Set OUR estimated sales value — always requires a recorded basis (§6). */
export async function setEstimatedValue(
  repo: Repository,
  brandId: string,
  opportunityId: string,
  value: number | null,
  basis: ValueBasis | null,
  currency: string | null,
  actorId: string | null,
): Promise<CommercialOpportunity> {
  const current = await repo.getOpportunity(brandId, opportunityId);
  if (!current) throw new PipelineError("opportunity not found");
  if (value !== null && basis === null) {
    throw new PipelineError("estimated_value requires value_basis");
  }
  const updated = await repo.updateOpportunity(brandId, opportunityId, {
    estimatedValue: value, valueBasis: value === null ? null : basis, currency,
  });
  await repo.recordOpportunityEvent({
    opportunityId, brandId, field: "estimated_value",
    oldValue: current.estimatedValue === null ? null : String(current.estimatedValue),
    newValue: value === null ? null : `${value} ${currency ?? ""} (${basis})`,
    actorId,
  });
  return updated!;
}

/** Assign the primary contact — must belong to the SAME brand (the
 *  composite FK enforces it at the database; we fail earlier with a
 *  clearer error). */
export async function setPrimaryContact(
  repo: Repository,
  brandId: string,
  opportunityId: string,
  contactId: string,
  actorId: string | null,
): Promise<CommercialOpportunity> {
  const current = await repo.getOpportunity(brandId, opportunityId);
  if (!current) throw new PipelineError("opportunity not found");
  const contact = await repo.listContacts(brandId, { limit: 200, offset: 0 });
  if (!contact.items.some((c) => c.id === contactId)) {
    throw new PipelineError("contact not found in this brand");
  }
  const updated = await repo.updateOpportunity(brandId, opportunityId, {
    primaryContactId: contactId,
  });
  await repo.recordOpportunityEvent({
    opportunityId, brandId, field: "primary_contact",
    oldValue: current.primaryContactId, newValue: contactId, actorId,
  });
  return updated!;
}

/** Compute and persist the commercial score for an opportunity. */
export async function rescoreOpportunity(
  repo: Repository,
  brand: Brand,
  opportunityId: string,
  input: Omit<CommercialScoreInput, "demandClass">,
): Promise<{ opportunity: CommercialOpportunity; score: CommercialScoreResult }> {
  const current = await repo.getOpportunity(brand.id, opportunityId);
  if (!current) throw new PipelineError("opportunity not found");
  const score = computeCommercialScore(
    { demandClass: current.demandClass, ...input },
    commercialWeightsFor(brand),
  );
  const opportunity = await repo.updateOpportunity(brand.id, opportunityId, {
    commercialFit: score.fit,
    confidence: score.confidence,
    scoreExplanation: score.explanation as unknown as Record<string, unknown>,
  });
  return { opportunity: opportunity!, score };
}
