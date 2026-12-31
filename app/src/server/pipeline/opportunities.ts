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
  Brand, CommercialOpportunity, DemandClass, OpportunityOrigin, Order,
  OpportunityStage, ProductRequirement, Quotation, Repository, ValueBasis,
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
  contactId: string | null,
  actorId: string | null,
): Promise<CommercialOpportunity> {
  const current = await repo.getOpportunity(brandId, opportunityId);
  if (!current) throw new PipelineError("opportunity not found");
  if (contactId !== null) {
    const contacts = await repo.listContacts(brandId, { limit: 1000, offset: 0 });
    if (!contacts.items.some((c) => c.id === contactId)) {
      throw new PipelineError("contact not found in this brand");
    }
  }
  if (current.primaryContactId === contactId) return current;
  const updated = await repo.updateOpportunity(brandId, opportunityId, {
    primaryContactId: contactId,
  });
  await repo.recordOpportunityEvent({
    opportunityId, brandId, field: "primary_contact",
    oldValue: current.primaryContactId, newValue: contactId, actorId,
  });
  return updated!;
}

/** Set or clear the next action shown on the pipeline and workspace. */
export async function setNextAction(
  repo: Repository,
  brandId: string,
  opportunityId: string,
  nextAction: string | null,
  actorId: string | null,
): Promise<CommercialOpportunity> {
  const current = await repo.getOpportunity(brandId, opportunityId);
  if (!current) throw new PipelineError("opportunity not found");
  const normalized = nextAction?.trim() || null;
  if (current.nextAction === normalized) return current;
  const updated = await repo.updateOpportunity(brandId, opportunityId, {
    nextAction: normalized,
  });
  await repo.recordOpportunityEvent({
    opportunityId, brandId, field: "next_action",
    oldValue: current.nextAction, newValue: normalized, actorId,
  });
  return updated!;
}

/** Marks an opportunity won with a real recorded order value. Creates the
 *  order BEFORE flipping the stage — the only safe ordering, since a
 *  mid-failure must never leave an opportunity "won" with no value
 *  captured. Idempotent per opportunity: a repeat call reuses the
 *  existing order rather than creating a second one or changing its value. */
export async function closeOpportunityWon(
  repo: Repository,
  brandId: string,
  opportunityId: string,
  value: number,
  currency: string,
  notes: string | null,
  actorId: string | null,
): Promise<{ opportunity: CommercialOpportunity; order: Order }> {
  if (!Number.isFinite(value) || value <= 0) {
    throw new PipelineError("order value must be a finite number greater than zero");
  }
  if (!currency) throw new PipelineError("currency is required");
  const current = await repo.getOpportunity(brandId, opportunityId);
  if (!current) throw new PipelineError("opportunity not found");
  let order = await repo.getOrderByOpportunity(brandId, opportunityId);
  if (!order) {
    order = await repo.createOrder({ brandId, opportunityId, value, currency, notes });
  }
  const opportunity = await transitionStage(repo, brandId, opportunityId, "won", actorId);
  return { opportunity, order };
}

/** Pure selection rule for pre-filling the "Mark Won" value from an
 *  existing quotation: newest accepted quotation with a usable amount,
 *  or null if none qualifies. `quotations` must already be ordered
 *  newest-first (as `listQuotations` returns it). */
export function pickQuotationForPrefill(quotations: Quotation[]): Quotation | null {
  return quotations.find((q) => q.status === "accepted" && q.totalAmount !== null) ?? null;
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

/** Stages a qualifying reply classification maps to, and the honest,
 *  classification-derived next action - never an invented commercial
 *  claim, just a restatement of what the classification itself already
 *  says. Classifications not listed here don't qualify (e.g.
 *  "not_interested", "out_of_office") - nothing is created for them. */
const REPLY_QUALIFICATION: Record<string, { stage: OpportunityStage; demandClass: DemandClass; nextAction: string }> = {
  rfq: { stage: "rfq_received", demandClass: "confirmed", nextAction: "Respond to the RFQ received by email" },
  positive_interest: { stage: "qualified", demandClass: "inferred", nextAction: "Follow up on the interest expressed by email" },
  meeting_request: { stage: "qualified", demandClass: "inferred", nextAction: "Schedule the meeting requested by email" },
  catalogue_request: { stage: "qualified", demandClass: "inferred", nextAction: "Send the catalogue requested by email" },
  negotiation: { stage: "negotiation", demandClass: "confirmed", nextAction: "Continue the price/terms negotiation by email" },
};

const STAGE_ORDER: OpportunityStage[] = [
  "discovered", "researching", "qualified", "contact_identified", "contact_approved",
  "outreach_ready", "rfq_received", "sourcing", "supplier_matched",
  "quotation_submitted", "negotiation", "purchase_order", "won", "lost",
];

/** Index of a stage in the canonical forward workflow order. */
export function stageIndex(stage: OpportunityStage): number {
  return STAGE_ORDER.indexOf(stage);
}

/**
 * Creates (or advances) an opportunity from a genuinely qualifying inbound
 * reply — "don't stop the sales workflow at a positive email reply" (the
 * user's own master brief, independently confirmed by the Pipeline page's
 * own prior empty-state copy: "They are created from product requirements
 * or vendor-registration programmes" — nothing from a real conversation).
 *
 * At most one open (non-won/lost) origin='email_reply' opportunity per
 * buyer company: a later qualifying reply advances it rather than
 * duplicating it, and a classification implying an EARLIER stage than
 * where it already is never moves it backward (e.g. a stray
 * "catalogue_request" after it's already reached "negotiation" doesn't
 * regress it). An "rfq" classification additionally creates a real Rfq
 * row, once — a second rfq-classified reply for the same opportunity
 * advances/keeps the stage but does not create a second Rfq row. Every
 * Rfq field that isn't actually known (specifications, quantities, target
 * price, deadline) is left null — nothing is extracted or invented from
 * the reply's free text.
 *
 * Returns null for a non-qualifying classification (nothing created).
 */
export async function createOrAdvanceOpportunityFromReply(
  repo: Repository,
  brandId: string,
  input: {
    buyerCompanyId: string;
    primaryContactId: string | null;
    classification: string;
    messageId: string;
    receivedAt: string;
  },
): Promise<{ opportunity: CommercialOpportunity; created: boolean; rfqCreated: boolean } | null> {
  const plan = REPLY_QUALIFICATION[input.classification];
  if (!plan) return null;

  const rank = (s: OpportunityStage) => STAGE_ORDER.indexOf(s);
  const { items } = await repo.listOpportunities(brandId, {
    origin: "email_reply", buyerCompanyId: input.buyerCompanyId, limit: 50,
  });
  const existing = items.find((o) => o.stage !== "won" && o.stage !== "lost") ?? null;

  let opportunity: CommercialOpportunity;
  let created = false;
  if (existing) {
    opportunity = existing;
    if (rank(plan.stage) > rank(existing.stage)) {
      opportunity = await transitionStage(repo, brandId, existing.id, plan.stage, null);
    }
    if (!existing.primaryContactId && input.primaryContactId) {
      opportunity = await setPrimaryContact(repo, brandId, existing.id, input.primaryContactId, null);
    }
  } else {
    opportunity = await repo.createOpportunity({
      brandId,
      buyerCompanyId: input.buyerCompanyId,
      requirementId: null,
      awardLotId: null,
      registrationOpportunityId: null,
      primaryContactId: input.primaryContactId,
      origin: "email_reply",
      stage: plan.stage,
      demandClass: plan.demandClass,
      estimatedValue: null,
      currency: null,
      valueBasis: null,
      estimatedQuantity: null,
      targetDeliveryDate: null,
      nextAction: plan.nextAction,
      ownerUserId: null,
    });
    await repo.recordOpportunityEvent({
      opportunityId: opportunity.id, brandId, field: "created",
      oldValue: null, newValue: `email_reply (${input.classification})`, actorId: null,
    });
    created = true;
  }

  let rfqCreated = false;
  if (input.classification === "rfq") {
    const existingRfqs = await repo.listRfqs(brandId, opportunity.id);
    if (existingRfqs.length === 0) {
      await repo.createRfq({
        opportunityId: opportunity.id,
        brandId,
        reference: null,
        specifications: {},
        quantities: {},
        targetPrice: null,
        currency: null,
        responseDeadline: null,
        sourceId: null,
        receivedAt: input.receivedAt,
      });
      rfqCreated = true;
    }
  }

  return { opportunity, created, rfqCreated };
}
