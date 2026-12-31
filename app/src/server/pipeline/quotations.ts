/**
 * Commercial quotation workflow.
 *
 * The quotations table already existed, but there was no service or UI for
 * creating and moving a quotation through draft → submitted → negotiation →
 * accepted/rejected. These functions keep the same brand-scoped, human-gated
 * discipline as the opportunity pipeline:
 *  - the opportunity must belong to the active brand;
 *  - an RFQ link must belong to that same opportunity;
 *  - amounts are recomputed from quantity × unit price (never trusted from JSON);
 *  - only drafts are editable, and statuses move forward only;
 *  - every meaningful change appends an opportunity event.
 */

import { z } from "zod";
import {
  QUOTATION_NEXT_STATUSES,
  QUOTATION_STATUS_LABELS,
  lineAmount,
  quotationPayload,
  quotationTotal,
  type QuotationLineItem,
  type QuotationStatusValue,
} from "@/lib/quotation";
import type { Quotation, QuotationStatus, Repository } from "@/server/db/types";
import { PipelineError } from "./opportunities";

const lineItemInputSchema = z.object({
  description: z
    .string()
    .trim()
    .min(1, "Each line item needs a description.")
    .max(300, "A line-item description must be 300 characters or fewer."),
  quantity: z
    .number({ invalid_type_error: "Quantity must be a number." })
    .finite("Quantity must be a finite number.")
    .positive("Quantity must be greater than 0.")
    .max(1_000_000_000, "Quantity is too large."),
  unitPrice: z
    .number({ invalid_type_error: "Unit price must be a number." })
    .finite("Unit price must be a finite number.")
    .min(0, "Unit price cannot be negative.")
    .max(1_000_000_000_000, "Unit price is too large."),
});

export const quotationLineItemsSchema = z
  .array(lineItemInputSchema)
  .min(1, "Add at least one line item.")
  .max(50, "A quotation can have at most 50 line items.");

function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Invalid quotation.";
}

/** Parse the JSON emitted by the quotation builder and recompute amounts. */
export function parseQuotationItemsJson(raw: string): QuotationLineItem[] {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new PipelineError("Line items could not be read. Add at least one valid line item.");
  }
  const parsed = quotationLineItemsSchema.safeParse(data);
  if (!parsed.success) throw new PipelineError(firstIssue(parsed.error));
  return parsed.data.map((item) => ({
    description: item.description,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    amount: lineAmount(item.quantity, item.unitPrice),
  }));
}

/** Validate and normalise the non-line-item part of a quotation submission. */
export function normalizeQuotationMeta(raw: {
  currency: unknown;
  notes?: unknown;
  rfqId?: unknown;
}): { currency: string; notes: string | null; rfqId: string | null } {
  const currency = String(raw.currency ?? "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new PipelineError("Currency must be a 3-letter code such as USD.");
  }
  const notes = typeof raw.notes === "string" ? raw.notes.trim() : "";
  if (notes.length > 2000) throw new PipelineError("Notes must be 2000 characters or fewer.");
  const rfqRaw = typeof raw.rfqId === "string" ? raw.rfqId.trim() : "";
  if (rfqRaw && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rfqRaw)) {
    throw new PipelineError("Choose a valid RFQ.");
  }
  return { currency, notes: notes || null, rfqId: rfqRaw || null };
}

export interface QuotationDraftInput {
  items: QuotationLineItem[];
  currency: string;
  notes?: string | null;
  rfqId?: string | null;
}

function normalizedInput(input: QuotationDraftInput) {
  const parsed = quotationLineItemsSchema.safeParse(
    input.items.map((i) => ({
      description: i.description,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
    })),
  );
  if (!parsed.success) throw new PipelineError(firstIssue(parsed.error));
  const meta = normalizeQuotationMeta({
    currency: input.currency,
    notes: input.notes ?? "",
    rfqId: input.rfqId ?? "",
  });
  const items: QuotationLineItem[] = parsed.data.map((item) => ({
    description: item.description,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    amount: lineAmount(item.quantity, item.unitPrice),
  }));
  return { items, total: quotationTotal(items), ...meta };
}

async function validateOpportunity(
  repo: Repository,
  brandId: string,
  opportunityId: string,
): Promise<void> {
  const opportunity = await repo.getOpportunity(brandId, opportunityId);
  if (!opportunity) throw new PipelineError("Opportunity not found.");
}

async function validateRfq(
  repo: Repository,
  brandId: string,
  opportunityId: string,
  rfqId: string | null,
): Promise<string | null> {
  if (!rfqId) return null;
  const rfqs = await repo.listRfqs(brandId, opportunityId);
  if (!rfqs.some((r) => r.id === rfqId)) {
    throw new PipelineError("Selected RFQ does not belong to this opportunity.");
  }
  return rfqId;
}

function describeAmount(currency: string, total: number): string {
  return `${currency} ${total.toFixed(2)}`;
}

/** Create a new draft quotation for an opportunity. */
export async function createQuotationDraft(
  repo: Repository,
  brandId: string,
  opportunityId: string,
  input: QuotationDraftInput,
  actorId: string | null,
): Promise<Quotation> {
  await validateOpportunity(repo, brandId, opportunityId);
  const normalized = normalizedInput(input);
  const rfqId = await validateRfq(repo, brandId, opportunityId, normalized.rfqId);

  const quote = await repo.createQuotation({
    opportunityId,
    rfqId,
    brandId,
    items: quotationPayload(normalized.items),
    totalAmount: normalized.total,
    currency: normalized.currency,
    notes: normalized.notes,
    status: "draft",
    submittedAt: null,
  });
  await repo.recordOpportunityEvent({
    opportunityId,
    brandId,
    field: "quotation_created",
    oldValue: null,
    newValue: `${quote.id.slice(0, 8)} · ${describeAmount(quote.currency ?? normalized.currency, quote.totalAmount ?? 0)} draft`,
    actorId,
  });
  return quote;
}

/** Edit a draft quotation. Submitted/terminal quotations are immutables. */
export async function updateQuotationDraft(
  repo: Repository,
  brandId: string,
  opportunityId: string,
  quotationId: string,
  input: QuotationDraftInput,
  actorId: string | null,
): Promise<Quotation> {
  await validateOpportunity(repo, brandId, opportunityId);
  const existing = (await repo.listQuotations(brandId, opportunityId)).find(
    (q) => q.id === quotationId,
  );
  if (!existing) throw new PipelineError("Quotation not found.");
  if (existing.status !== "draft") {
    throw new PipelineError("Only draft quotations can be edited.");
  }
  const normalized = normalizedInput(input);
  const rfqId = await validateRfq(repo, brandId, opportunityId, normalized.rfqId);

  const updated = await repo.updateQuotation(brandId, quotationId, {
    items: quotationPayload(normalized.items),
    totalAmount: normalized.total,
    currency: normalized.currency,
    rfqId,
    notes: normalized.notes,
  });
  if (!updated) throw new PipelineError("Quotation not found.");
  await repo.recordOpportunityEvent({
    opportunityId,
    brandId,
    field: "quotation_updated",
    oldValue: describeAmount(existing.currency ?? "", existing.totalAmount ?? 0),
    newValue: describeAmount(normalized.currency, normalized.total),
    actorId,
  });
  return updated;
}

/** Move a quotation forward through its status workflow. */
export async function transitionQuotationStatus(
  repo: Repository,
  brandId: string,
  opportunityId: string,
  quotationId: string,
  nextStatus: string,
  actorId: string | null,
): Promise<Quotation> {
  await validateOpportunity(repo, brandId, opportunityId);
  if (!Object.prototype.hasOwnProperty.call(QUOTATION_STATUS_LABELS, nextStatus)) {
    throw new PipelineError("Unknown quotation status.");
  }
  const next = nextStatus as QuotationStatusValue;
  const existing = (await repo.listQuotations(brandId, opportunityId)).find(
    (q) => q.id === quotationId,
  );
  if (!existing) throw new PipelineError("Quotation not found.");
  if (!QUOTATION_NEXT_STATUSES[existing.status].includes(next)) {
    throw new PipelineError(
      `Cannot move quotation from ${QUOTATION_STATUS_LABELS[existing.status]} to ${QUOTATION_STATUS_LABELS[next]}.`,
    );
  }
  const submittedAt = next === "submitted"
    ? existing.submittedAt ?? new Date().toISOString()
    : undefined;
  await repo.updateQuotationStatus(
    brandId,
    quotationId,
    next as QuotationStatus,
    submittedAt,
  );
  await repo.recordOpportunityEvent({
    opportunityId,
    brandId,
    field: "quotation_status",
    oldValue: existing.status,
    newValue: next,
    actorId,
  });
  return {
    ...existing,
    status: next as QuotationStatus,
    submittedAt: submittedAt ?? existing.submittedAt,
    updatedAt: new Date().toISOString(),
  };
}
