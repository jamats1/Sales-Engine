import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  Briefcase,
  CalendarDays,
  FileText,
  GitBranch,
  Lock,
  Pencil,
} from "lucide-react";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { pickQuotationForPrefill } from "@/server/pipeline/opportunities";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { countryName } from "@/lib/countries";
import { readQuotationLineItems } from "@/lib/quotation";
import { formatDate } from "@/lib/utils";
import { BuyerContacts } from "./buyer-contacts";
import { OpportunityDetails } from "./opportunity-details-form";
import { OpportunityOutcome } from "./opportunity-outcome";
import { OpportunityStagePanel } from "./opportunity-stage-panel";
import { OpportunityTimeline } from "./opportunity-timeline";
import { QuotationBuilder, type EditableQuotation } from "./quotation-builder";
import { QuotationList } from "./quotation-list";
import { RfqList } from "./rfq-list";
import {
  DEMAND_LABELS,
  ORIGIN_LABELS,
  STAGE_LABELS,
  demandTone,
  formatMoneyCompact,
  moneyWithCurrency,
  originTone,
  shortRef,
  stageTone,
  valueBasisLabel,
  withCurrency,
} from "./opportunity-ui";

export const dynamic = "force-dynamic";

interface WorkspaceSearchParams {
  editQuote?: string | string[];
}

export default async function OpportunityWorkspacePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<WorkspaceSearchParams>;
}) {
  const ctx = await requireAppContext();
  const { id } = await params;
  const sp = await searchParams;
  const repo = getRepository();

  // Brand-scoped lookup: an opportunity from another brand behaves as missing.
  const opportunity = await repo.getOpportunity(ctx.brand.id, id);
  if (!opportunity) notFound();

  const [company, contactPage, quotations, rfqs, events, order] = await Promise.all([
    repo.getCompanyDetail(ctx.brand.id, opportunity.buyerCompanyId),
    repo.listContacts(ctx.brand.id, { companyId: opportunity.buyerCompanyId, limit: 1000 }),
    repo.listQuotations(ctx.brand.id, id),
    repo.listRfqs(ctx.brand.id, id),
    repo.listOpportunityEvents(ctx.brand.id, id),
    repo.getOrderByOpportunity(ctx.brand.id, id),
  ]);

  const contacts = contactPage.items;
  const canEdit = ctx.brand.role !== "sales";
  const isOpen = opportunity.stage !== "won" && opportunity.stage !== "lost";
  const buyerName = company?.displayName ?? "Unknown buyer";

  // ?editQuote=<draft id> opens an editable draft in the builder. Only drafts
  // qualify; anything else keeps the builder in "new draft" mode with a note.
  const editQuoteParam = Array.isArray(sp.editQuote) ? sp.editQuote[0] : sp.editQuote;
  const editQuoteId =
    typeof editQuoteParam === "string" && editQuoteParam.trim() ? editQuoteParam.trim() : null;
  const editableDraft =
    canEdit && editQuoteId
      ? (quotations.find((quote) => quote.id === editQuoteId && quote.status === "draft") ?? null)
      : null;
  const editUnavailable = Boolean(canEdit && editQuoteId && !editableDraft);

  const editQuote: EditableQuotation | null = editableDraft
    ? {
        id: editableDraft.id,
        items: readQuotationLineItems(editableDraft.items),
        currency: editableDraft.currency ?? opportunity.currency ?? "USD",
        notes: editableDraft.notes ?? "",
        rfqId: editableDraft.rfqId,
      }
    : null;

  const defaultCurrency =
    opportunity.currency ?? quotations[0]?.currency ?? rfqs[0]?.currency ?? "USD";

  const rfqOptions = rfqs.map((rfq) => ({
    id: rfq.id,
    label: `${
      rfq.reference?.trim() ? rfq.reference.trim() : `RFQ ${shortRef(rfq.id)}`
    } · ${formatDate(rfq.receivedAt)}`,
  }));

  // Mark-won prefill: newest accepted quotation with a usable amount, else
  // the opportunity's own estimated value/currency.
  const acceptedQuote = pickQuotationForPrefill(quotations);
  const prefillValue = acceptedQuote?.totalAmount ?? opportunity.estimatedValue ?? null;
  const prefillCurrency = acceptedQuote?.currency ?? opportunity.currency ?? "";
  let prefillNote: string | null = null;
  if (acceptedQuote && acceptedQuote.totalAmount !== null) {
    prefillNote = `Prefilled from the newest accepted quotation (${withCurrency(
      acceptedQuote.currency ?? opportunity.currency,
      formatMoneyCompact(acceptedQuote.totalAmount),
    )}${acceptedQuote.submittedAt ? `, submitted ${formatDate(acceptedQuote.submittedAt)}` : ""}). Edit it if the final order value differs.`;
  } else if (opportunity.estimatedValue !== null) {
    prefillNote = `Prefilled from the opportunity's estimated value (${moneyWithCurrency(
      opportunity.currency,
      opportunity.estimatedValue,
      { compact: true },
    )}). Edit it if the final order value differs.`;
  }

  const contactOptions = contacts.map((contact) => ({
    id: contact.id,
    fullName: contact.fullName,
    role: contact.role,
    email: contact.email,
  }));

  return (
    <div className="space-y-5">
      {/* ── Header ─────────────────────────────────────────────── */}
      <div className="space-y-3">
        <Link href="/pipeline" className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" />
          Commercial pipeline
        </Link>

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 shadow-sm">
              <Briefcase className="h-5 w-5 text-emerald-400" />
            </span>
            <div className="min-w-0">
              <h1 className="text-xl font-semibold tracking-tight">Opportunity workspace</h1>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-muted-foreground">
                <Link
                  href={`/companies/${opportunity.buyerCompanyId}`}
                  className="font-medium text-primary hover:underline"
                >
                  {buyerName}
                </Link>
                {company?.countryCode && (
                  <span>{`· ${company.countryCode} · ${countryName(company.countryCode)}`}</span>
                )}
                {company?.industry && <span>· {company.industry}</span>}
              </p>
            </div>
          </div>
          {!canEdit && (
            <span className="inline-flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
              <Lock className="h-3 w-3" />
              {`Read-only (${ctx.brand.role})`}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={originTone(opportunity.origin)}>
            {ORIGIN_LABELS[opportunity.origin] ?? opportunity.origin}
          </Badge>
          <Badge variant={demandTone(opportunity.demandClass)}>
            {DEMAND_LABELS[opportunity.demandClass] ?? opportunity.demandClass}
          </Badge>
          <Badge variant={stageTone(opportunity.stage)}>
            {STAGE_LABELS[opportunity.stage] ?? opportunity.stage}
          </Badge>
          <span className="inline-flex items-center gap-1 rounded-full border bg-card px-2.5 py-0.5 text-xs font-medium">
            {opportunity.estimatedValue !== null
              ? withCurrency(opportunity.currency, formatMoneyCompact(opportunity.estimatedValue))
              : "Value not set"}
            {opportunity.estimatedValue !== null && opportunity.valueBasis && (
              <span className="font-normal text-muted-foreground">
                {`· ${valueBasisLabel(opportunity.valueBasis)}`}
              </span>
            )}
          </span>
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <CalendarDays className="h-3.5 w-3.5" />
            Created {formatDate(opportunity.createdAt)}
          </span>
        </div>
      </div>

      {!canEdit && (
        <div className="flex items-start gap-2 rounded-lg border bg-secondary/40 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <p>
            Read-only view: your role can review this opportunity, its quotations and its activity, but cannot
            edit details, move stages, mark it won or change quotation statuses.
          </p>
        </div>
      )}

      {/* ── Closed-state summary ───────────────────────────────── */}
      <OpportunityOutcome opportunity={opportunity} order={order} />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          {/* ── Deal details ───────────────────────────────────── */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2">
                <Pencil className="h-4 w-4 text-muted-foreground" />
                Deal details
              </CardTitle>
              <CardDescription>
                {canEdit
                  ? "Next action, estimated value, value basis and primary contact for this opportunity."
                  : "Current next action, estimated value, value basis and primary contact."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <OpportunityDetails
                opportunityId={opportunity.id}
                canEdit={canEdit}
                initial={{
                  nextAction: opportunity.nextAction,
                  estimatedValue: opportunity.estimatedValue,
                  currency: opportunity.currency,
                  valueBasis: opportunity.valueBasis,
                  primaryContactId: opportunity.primaryContactId,
                }}
                contacts={contactOptions}
              />
            </CardContent>
          </Card>

          {/* ── Stage & outcome (editors, open opportunities only) ─ */}
          {canEdit && isOpen && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2">
                  <GitBranch className="h-4 w-4 text-muted-foreground" />
                  Stage &amp; outcome
                </CardTitle>
                <CardDescription>
                  Move the opportunity forward, or close it as won with a recorded order value.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <OpportunityStagePanel
                  // Remount when the stage changes (fresh controls) or when the
                  // mark-won prefill source changes (e.g. a quotation becomes
                  // accepted) so the prefilled value/currency stay truthful.
                  key={`${opportunity.stage}|${prefillValue ?? "none"}|${prefillCurrency}`}
                  opportunityId={opportunity.id}
                  currentStage={opportunity.stage}
                  prefillValue={prefillValue}
                  prefillCurrency={prefillCurrency}
                  prefillNote={prefillNote}
                />
              </CardContent>
            </Card>
          )}

          {/* ── Quotation builder (editors) ─────────────────────── */}
          {canEdit && (
            <Card id="quotation-builder" className={editQuote ? "border-primary/40" : undefined}>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-muted-foreground" />
                      Quotation builder
                    </CardTitle>
                    <CardDescription>
                      {editQuote ? (
                        <>
                          Editing draft{" "}
                          <span className="font-medium text-foreground">
                            {`Quotation ${shortRef(editQuote.id)}`}
                          </span>
                          . Only drafts can be edited; saving leaves edit mode and updates the list below.
                        </>
                      ) : (
                        "Build a draft quotation line by line. Saving keeps it as a draft until you move its status."
                      )}
                    </CardDescription>
                  </div>
                  {editQuote && <Badge variant="warning">Editing draft</Badge>}
                </div>
              </CardHeader>
              <CardContent>
                <QuotationBuilder
                  key={editQuote ? `edit-${editQuote.id}` : "new"}
                  opportunityId={opportunity.id}
                  rfqs={rfqOptions}
                  defaultCurrency={defaultCurrency}
                  editQuote={editQuote}
                  editUnavailable={editUnavailable}
                />
              </CardContent>
            </Card>
          )}

          {/* ── Quotation list ─────────────────────────────────── */}
          <QuotationList
            opportunityId={opportunity.id}
            quotations={quotations}
            rfqs={rfqs}
            canEdit={canEdit}
            editingQuoteId={editableDraft?.id ?? null}
          />

          {/* ── RFQs ───────────────────────────────────────────── */}
          <RfqList
            opportunityId={opportunity.id}
            rfqs={rfqs}
            canEdit={canEdit}
            canAdd={canEdit && isOpen}
            defaultCurrency={defaultCurrency}
          />

          {/* ── Activity timeline ──────────────────────────────── */}
          <OpportunityTimeline
            events={events}
            contacts={contacts.map((contact) => ({ id: contact.id, fullName: contact.fullName }))}
          />
        </div>

        {/* ── Buyer & contacts ─────────────────────────────────── */}
        <div className="min-w-0 space-y-4">
          <BuyerContacts
            company={company}
            contacts={contacts}
            primaryContactId={opportunity.primaryContactId}
          />
        </div>
      </div>
    </div>
  );
}
