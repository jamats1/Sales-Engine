/**
 * Manual RFQ capture and RFQ status workflow.
 *
 * RFQs normally arrive through the inbound-reply pipeline, but that path is
 * unavailable while the mail worker/AI classifier are offline. Editors can now
 * record an RFQ manually. A real RFQ is human-entered demand evidence, so an
 * open early-stage opportunity advances to `rfq_received` and its demand class
 * becomes `confirmed` — exactly the evidence rule used by the automated reply
 * path. Closed opportunities are never reopened.
 *
 * Status moves are forward-only and every change is recorded on the
 * opportunity timeline.
 */

import {
  RFQ_NEXT_STATUSES,
  RFQ_STATUS_LABELS,
  isRfqStatusValue,
  type RfqStatusValue,
} from "@/lib/rfq";
import type { Rfq, RfqStatus, Repository } from "@/server/db/types";
import {
  PipelineError,
  setDemandClass,
  stageIndex,
  transitionStage,
} from "./opportunities";

export interface ManualRfqInput {
  reference?: string | null;
  specifications?: string | null;
  quantities?: string | null;
  targetPrice?: number | string | null;
  currency?: string | null;
  responseDeadline?: string | null;
}

interface NormalizedManualRfq {
  reference: string | null;
  specifications: Record<string, unknown>;
  quantities: Record<string, unknown>;
  targetPrice: number | null;
  currency: string | null;
  responseDeadline: string | null;
}

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Validate and normalise a manually-entered RFQ. */
export function normalizeManualRfqInput(input: ManualRfqInput): NormalizedManualRfq {
  const reference = text(input.reference);
  if (reference.length > 160) {
    throw new PipelineError("RFQ reference must be 160 characters or fewer.");
  }
  const specifications = text(input.specifications);
  if (specifications.length > 2000) {
    throw new PipelineError("Requirements / specifications must be 2000 characters or fewer.");
  }
  const quantities = text(input.quantities);
  if (quantities.length > 1000) {
    throw new PipelineError("Quantities must be 1000 characters or fewer.");
  }

  const priceRaw =
    typeof input.targetPrice === "number" ? String(input.targetPrice) : text(input.targetPrice);
  let targetPrice: number | null = null;
  if (priceRaw) {
    const parsed = Number(priceRaw);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      throw new PipelineError("Target price must be a positive number.");
    }
    targetPrice = Math.round((parsed + Number.EPSILON) * 100) / 100;
  }

  const currency = text(input.currency).toUpperCase();
  if (currency && !/^[A-Z]{3}$/.test(currency)) {
    throw new PipelineError("Currency must be a 3-letter code such as USD.");
  }
  if (targetPrice !== null && !currency) {
    throw new PipelineError("Currency is required when a target price is entered.");
  }

  const deadlineRaw = text(input.responseDeadline);
  let responseDeadline: string | null = null;
  if (deadlineRaw) {
    if (!DATE_ONLY_RE.test(deadlineRaw)) {
      throw new PipelineError("Response deadline must be a date (YYYY-MM-DD).");
    }
    const parsed = new Date(`${deadlineRaw}T12:00:00.000Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== deadlineRaw) {
      throw new PipelineError("Response deadline is not a valid date.");
    }
    responseDeadline = parsed.toISOString();
  }

  return {
    reference: reference || null,
    specifications: specifications ? { requirements: specifications } : {},
    quantities: quantities ? { quantities } : {},
    targetPrice,
    currency: currency || null,
    responseDeadline,
  };
}

/**
 * Record an RFQ manually against an open opportunity.
 * Advances an early open opportunity to rfq_received and confirms demand.
 */
export async function createManualRfq(
  repo: Repository,
  brandId: string,
  opportunityId: string,
  input: ManualRfqInput,
  actorId: string | null,
): Promise<Rfq> {
  const opportunity = await repo.getOpportunity(brandId, opportunityId);
  if (!opportunity) throw new PipelineError("Opportunity not found.");
  if (opportunity.stage === "won" || opportunity.stage === "lost") {
    throw new PipelineError("Closed opportunities cannot receive new RFQs.");
  }
  const normalized = normalizeManualRfqInput(input);
  const rfq = await repo.createRfq({
    opportunityId,
    brandId,
    receivedAt: new Date().toISOString(),
    reference: normalized.reference,
    specifications: normalized.specifications,
    quantities: normalized.quantities,
    targetPrice: normalized.targetPrice,
    currency: normalized.currency,
    responseDeadline: normalized.responseDeadline,
    sourceId: null,
    status: "received",
  });
  await repo.recordOpportunityEvent({
    opportunityId,
    brandId,
    field: "rfq_created",
    oldValue: null,
    newValue: `${normalized.reference ?? `RFQ ${rfq.id.slice(0, 8)}`} received`,
    actorId,
  });

  if (stageIndex(opportunity.stage) < stageIndex("rfq_received")) {
    await transitionStage(repo, brandId, opportunityId, "rfq_received", actorId);
  }
  if (opportunity.demandClass !== "confirmed") {
    await setDemandClass(
      repo,
      brandId,
      opportunityId,
      "confirmed",
      { rfqId: rfq.id, reason: "Manual RFQ recorded" },
      actorId,
    );
  }
  return rfq;
}

/** Move an RFQ forward through its status workflow. */
export async function transitionRfqStatus(
  repo: Repository,
  brandId: string,
  opportunityId: string,
  rfqId: string,
  nextStatus: string,
  actorId: string | null,
): Promise<Rfq> {
  const opportunity = await repo.getOpportunity(brandId, opportunityId);
  if (!opportunity) throw new PipelineError("Opportunity not found.");
  if (!isRfqStatusValue(nextStatus)) {
    throw new PipelineError("Unknown RFQ status.");
  }
  const next = nextStatus as RfqStatusValue;
  const existing = (await repo.listRfqs(brandId, opportunityId)).find((rfq) => rfq.id === rfqId);
  if (!existing) throw new PipelineError("RFQ not found.");
  if (!RFQ_NEXT_STATUSES[existing.status].includes(next)) {
    throw new PipelineError(
      `Cannot move RFQ from ${RFQ_STATUS_LABELS[existing.status]} to ${RFQ_STATUS_LABELS[next]}.`,
    );
  }
  await repo.updateRfqStatus(brandId, rfqId, next as RfqStatus);
  await repo.recordOpportunityEvent({
    opportunityId,
    brandId,
    field: "rfq_status",
    oldValue: existing.status,
    newValue: next,
    actorId,
  });
  return {
    ...existing,
    status: next as RfqStatus,
    updatedAt: new Date().toISOString(),
  };
}
