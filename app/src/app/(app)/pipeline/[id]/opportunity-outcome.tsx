import { CheckCircle2, Receipt, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/utils";
import type { CommercialOpportunity, Order } from "@/server/db/types";
import { formatMoney, shortRef, withCurrency } from "./opportunity-ui";

/**
 * Closed-state summary shown at the top of the workspace:
 *  - won  → order summary (value, currency, reference, closed date, notes)
 *  - lost → closed state with the decision date
 * Open opportunities render nothing here.
 */
export function OpportunityOutcome({
  opportunity,
  order,
}: {
  opportunity: CommercialOpportunity;
  order: Order | null;
}) {
  if (opportunity.stage === "won") {
    return (
      <Card className="border-emerald-500/40 bg-emerald-500/[0.04]">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-5 w-5" />
                Won — order summary
              </CardTitle>
              <CardDescription>
                This opportunity is closed as won.
                {order
                  ? " The order below anchors revenue reporting for this deal."
                  : " No order record was found for it."}
              </CardDescription>
            </div>
            <Badge variant="success">Won</Badge>
          </div>
        </CardHeader>
        <CardContent>
          {order ? (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground/70">
                    Order value
                  </div>
                  <div className="mt-1 text-xl font-semibold tabular-nums">
                    {withCurrency(order.currency, formatMoney(order.value))}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground/70">
                    Order reference
                  </div>
                  <div
                    className="mt-1 inline-flex items-center gap-1.5 text-sm font-medium"
                    title={`Order ID ${order.id}`}
                  >
                    <Receipt className="h-3.5 w-3.5 text-muted-foreground" />
                    {`ORD-${shortRef(order.id)}`}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground/70">
                    Closed on
                  </div>
                  <div className="mt-1 text-sm font-medium">{formatDate(order.closedAt)}</div>
                </div>
              </div>
              {order.notes && (
                <div className="border-t pt-3">
                  <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground/70">
                    Order notes
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground">
                    {order.notes}
                  </p>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Order records are immutable from the workspace. The quotation history and activity timeline below
                preserve how the deal reached this point.
              </p>
            </div>
          ) : (
            <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
              This opportunity is marked won, but no order record was found for it. An order is created by the
              mark-won flow; check the activity timeline for what happened.
            </p>
          )}
        </CardContent>
      </Card>
    );
  }

  if (opportunity.stage === "lost") {
    return (
      <Card className="border-destructive/40 bg-destructive/[0.04]">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-destructive">
                <XCircle className="h-5 w-5" />
                Closed as lost
              </CardTitle>
              <CardDescription>
                This opportunity is closed and stays in the pipeline for reporting. It is excluded from open
                pipeline value and no order was created.
              </CardDescription>
            </div>
            <Badge variant="destructive">Lost</Badge>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
            <span>
              Closed on{" "}
              <span className="font-medium text-foreground">
                {formatDate(opportunity.humanDecisionAt ?? opportunity.updatedAt)}
              </span>
            </span>
            <span>
              Order value{" "}
              <span className="font-medium text-foreground">
                {opportunity.estimatedValue !== null
                  ? withCurrency(opportunity.currency, formatMoney(opportunity.estimatedValue))
                  : "not recorded"}
              </span>
            </span>
          </div>
        </CardContent>
      </Card>
    );
  }

  return null;
}
