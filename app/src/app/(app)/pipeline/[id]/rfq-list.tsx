import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FileText } from "lucide-react";
import { formatDate } from "@/lib/utils";
import type { Rfq } from "@/server/db/types";
import {
  formatMoneyCompact,
  formatStructuredValue,
  humanizeToken,
  rfqStatusLabel,
  rfqStatusTone,
  shortRef,
  withCurrency,
} from "./opportunity-ui";

/**
 * RFQ list for the workspace. RFQs are read-only here (they are created by
 * the inbound-reply flow); a quotation draft can be linked to one through the
 * builder's RFQ selector.
 */
export function RfqList({ rfqs }: { rfqs: Rfq[] }) {
  return (
    <Card id="rfqs">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-muted-foreground" />
              RFQs
            </CardTitle>
            <CardDescription>
              Requests for quotation recorded against this opportunity. Quotation drafts can be linked to one.
            </CardDescription>
          </div>
          <Badge variant="muted" className="tabular-nums">
            {rfqs.length}
          </Badge>
        </div>
      </CardHeader>
      <CardContent>
        {rfqs.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed px-4 py-8 text-center">
            <FileText className="mb-2 h-7 w-7 text-muted-foreground/30" />
            <p className="text-sm font-medium text-muted-foreground">No RFQs recorded yet.</p>
            <p className="mt-1 max-w-md text-xs text-muted-foreground/70">
              RFQs are logged when a buyer sends a qualifying request (for example, an email reply classified as
              an RFQ). Once one exists here, you can link a quotation draft to it.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {rfqs.map((rfq) => {
              const specs = Object.entries(rfq.specifications ?? {});
              const quantities = Object.entries(rfq.quantities ?? {});
              const label = rfq.reference?.trim() ? rfq.reference.trim() : `RFQ ${shortRef(rfq.id)}`;
              return (
                <div
                  key={rfq.id}
                  id={`rfq-${rfq.id}`}
                  className="rounded-lg border bg-secondary/20 p-3 sm:p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold" title={`RFQ ID ${rfq.id}`}>
                        {label}
                      </span>
                      <Badge variant={rfqStatusTone(rfq.status)}>{rfqStatusLabel(rfq.status)}</Badge>
                    </div>
                    <span className="text-[11px] text-muted-foreground">
                      Received {formatDate(rfq.receivedAt)}
                    </span>
                  </div>

                  <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    {rfq.targetPrice !== null && (
                      <span>
                        Target price:{" "}
                        <span className="font-medium text-foreground/80">
                          {withCurrency(rfq.currency, formatMoneyCompact(rfq.targetPrice))}
                        </span>
                      </span>
                    )}
                    {rfq.responseDeadline && (
                      <span>
                        Response deadline:{" "}
                        <span className="font-medium text-foreground/80">
                          {formatDate(rfq.responseDeadline)}
                        </span>
                      </span>
                    )}
                    {rfq.targetPrice === null && !rfq.responseDeadline && (
                      <span>No target price or response deadline recorded.</span>
                    )}
                  </div>

                  {(specs.length > 0 || quantities.length > 0) && (
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      {specs.length > 0 && <StructuredBlock title="Specifications" entries={specs} />}
                      {quantities.length > 0 && <StructuredBlock title="Quantities" entries={quantities} />}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function StructuredBlock({ title, entries }: { title: string; entries: [string, unknown][] }) {
  return (
    <div className="min-w-0 rounded-md border bg-background/50 p-2.5">
      <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground/70">
        {title}
      </div>
      <dl className="space-y-1 text-xs">
        {entries.map(([key, value]) => (
          <div key={key} className="flex flex-wrap gap-x-2">
            <dt className="text-muted-foreground">{`${humanizeToken(key)}:`}</dt>
            <dd className="min-w-0 break-words">{formatStructuredValue(value)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
