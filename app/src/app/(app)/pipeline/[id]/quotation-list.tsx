import Link from "next/link";
import { Pencil, Receipt } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  QUOTATION_STATUS_LABELS,
  quotationTotal,
  readQuotationLineItems,
} from "@/lib/quotation";
import { formatDate } from "@/lib/utils";
import type { Quotation, Rfq } from "@/server/db/types";
import { QuotationStatusButtons } from "./quotation-status-buttons";
import {
  formatMoney,
  formatQuantity,
  quotationStatusTone,
  shortRef,
  withCurrency,
} from "./opportunity-ui";

/**
 * Quotation list for the workspace (server-rendered). Newest first. Only
 * drafts expose an edit link, and status buttons are only rendered for
 * editors — sales users get a read-only history.
 */
export function QuotationList({
  opportunityId,
  quotations,
  rfqs,
  canEdit,
  editingQuoteId,
}: {
  opportunityId: string;
  quotations: Quotation[];
  rfqs: Rfq[];
  canEdit: boolean;
  editingQuoteId: string | null;
}) {
  // Repo already returns newest-first; sort defensively so the UI contract
  // does not depend on repository ordering. Stable for equal timestamps.
  const ordered = [...quotations].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const rfqById = new Map(rfqs.map((rfq) => [rfq.id, rfq]));

  return (
    <Card id="quotations">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Receipt className="h-4 w-4 text-muted-foreground" />
              Quotations
            </CardTitle>
            <CardDescription>
              {canEdit
                ? "Newest first. Drafts can be edited and statuses only move forward."
                : "Newest first. Quotation history for this opportunity."}
            </CardDescription>
          </div>
          <Badge variant="muted" className="tabular-nums">
            {quotations.length}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {ordered.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed px-4 py-8 text-center">
            <Receipt className="mb-2 h-7 w-7 text-muted-foreground/30" />
            <p className="text-sm font-medium text-muted-foreground">No quotations yet.</p>
            <p className="mt-1 max-w-md text-xs text-muted-foreground/70">
              {canEdit
                ? "Use the quotation builder above to save a draft for this opportunity."
                : "No quotations have been prepared for this opportunity."}
            </p>
          </div>
        ) : (
          ordered.map((quote) => {
            const items = readQuotationLineItems(quote.items);
            const total = quote.totalAmount ?? quotationTotal(items);
            const statusLabel = QUOTATION_STATUS_LABELS[quote.status] ?? quote.status;
            const isEditing = editingQuoteId === quote.id;
            const rfq = quote.rfqId ? rfqById.get(quote.rfqId) : undefined;
            const rfqLabel = quote.rfqId
              ? rfq?.reference?.trim()
                ? rfq.reference.trim()
                : `RFQ ${shortRef(rfq?.id ?? quote.rfqId)}`
              : null;

            return (
              <div
                key={quote.id}
                id={`quotation-${quote.id}`}
                className={
                  isEditing
                    ? "rounded-lg border border-primary/50 bg-primary/5 p-3 sm:p-4"
                    : "rounded-lg border bg-secondary/20 p-3 sm:p-4"
                }
              >
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold" title={`Quotation ID ${quote.id}`}>
                        {`Quotation ${shortRef(quote.id)}`}
                      </span>
                      <Badge variant={quotationStatusTone(quote.status)}>{statusLabel}</Badge>
                      {isEditing && <Badge variant="warning">Editing</Badge>}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[11px] text-muted-foreground">
                      <span>Created {formatDate(quote.createdAt)}</span>
                      <span>
                        {quote.submittedAt ? `Submitted ${formatDate(quote.submittedAt)}` : "Not submitted yet"}
                      </span>
                      {rfqLabel && (
                        <span>
                          RFQ:{" "}
                          <a
                            href={`#rfq-${quote.rfqId}`}
                            className="font-medium text-primary hover:underline"
                            title={rfqLabel}
                          >
                            {rfqLabel}
                          </a>
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {canEdit && quote.status === "draft" && (
                      <Link
                        href={`/pipeline/${opportunityId}?editQuote=${quote.id}#quotation-builder`}
                        className={buttonVariants({
                          variant: "outline",
                          size: "sm",
                          className: "h-7 px-2.5 text-[11px]",
                        })}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit draft
                      </Link>
                    )}
                    {canEdit && (
                      <QuotationStatusButtons
                        opportunityId={opportunityId}
                        quotationId={quote.id}
                        currentStatus={quote.status}
                      />
                    )}
                  </div>
                </div>

                <div className="mt-3 overflow-x-auto rounded-md border bg-background/60">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b">
                        <th className="px-3 py-2 text-left text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground/70">
                          Description
                        </th>
                        <th className="px-3 py-2 text-right text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground/70">
                          Qty
                        </th>
                        <th className="px-3 py-2 text-right text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground/70">
                          Unit price
                        </th>
                        <th className="px-3 py-2 pr-3 text-right text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground/70">
                          Amount
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-3 py-3 text-center text-muted-foreground">
                            No line items recorded on this quotation.
                          </td>
                        </tr>
                      ) : (
                        items.map((item, index) => (
                          <tr key={`${quote.id}-line-${index}`} className="border-b last:border-b-0">
                            <td className="px-3 py-2 align-top break-words">{item.description}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-right align-top tabular-nums">
                              {formatQuantity(item.quantity)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 text-right align-top tabular-nums">
                              {formatMoney(item.unitPrice)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 pr-3 text-right align-top font-medium tabular-nums">
                              {formatMoney(item.amount)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    <tfoot>
                      <tr className="border-t bg-secondary/30">
                        <td
                          colSpan={3}
                          className="px-3 py-2 text-right text-[11px] font-medium text-muted-foreground"
                        >
                          Total
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 pr-3 text-right text-sm font-semibold tabular-nums">
                          {withCurrency(quote.currency, formatMoney(total))}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {quote.notes && (
                  <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">
                    <span className="font-medium text-foreground/80">Notes:</span> {quote.notes}
                  </p>
                )}
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}
