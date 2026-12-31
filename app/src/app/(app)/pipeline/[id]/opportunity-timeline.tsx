import { History } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { QUOTATION_STATUS_LABELS, type QuotationStatusValue } from "@/lib/quotation";
import { formatDate } from "@/lib/utils";
import type {
  DemandClass,
  OpportunityEvent,
  OpportunityOrigin,
  OpportunityStage,
  ValueBasis,
} from "@/server/db/types";
import {
  DEMAND_LABELS,
  ORIGIN_LABELS,
  STAGE_LABELS,
  VALUE_BASIS_LABELS,
  humanizeToken,
  valueBasisLabel,
} from "./opportunity-ui";

const EVENT_LABELS: Record<string, string> = {
  created: "Opportunity created",
  stage: "Stage changed",
  demand_class: "Demand class changed",
  estimated_value: "Estimated value changed",
  value_basis: "Value basis changed",
  currency: "Currency changed",
  primary_contact: "Primary contact changed",
  next_action: "Next action changed",
  quotation_created: "Quotation draft created",
  quotation_updated: "Quotation draft updated",
  quotation_status: "Quotation status changed",
  quotation_deleted: "Quotation removed",
  rfq_created: "RFQ recorded",
  rfq_updated: "RFQ updated",
  rfq_status: "RFQ status changed",
};

function eventLabel(field: string): string {
  return EVENT_LABELS[field] ?? (humanizeToken(field) || "Activity");
}

/** Convert a raw stored event value into a readable one for known fields. */
function mapEventValue(
  field: string,
  raw: string | null | undefined,
  contactNames: Map<string, string>,
): string | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const value = String(raw);
  switch (field) {
    case "created":
      return ORIGIN_LABELS[value as OpportunityOrigin] ?? humanizeToken(value);
    case "stage":
      return STAGE_LABELS[value as OpportunityStage] ?? humanizeToken(value);
    case "demand_class": {
      const match = /^([a-z_]+)(.*)$/.exec(value);
      const base = match?.[1] ?? value;
      const suffix = match?.[2] ?? "";
      return `${DEMAND_LABELS[base as DemandClass] ?? humanizeToken(base)}${suffix}`;
    }
    case "value_basis":
      return VALUE_BASIS_LABELS[value as ValueBasis] ?? humanizeToken(value);
    case "primary_contact":
      return contactNames.get(value) ?? `Contact ${value.slice(0, 8)}`;
    case "quotation_status":
      return QUOTATION_STATUS_LABELS[value as QuotationStatusValue] ?? humanizeToken(value);
    case "rfq_status":
      return humanizeToken(value);
    case "estimated_value":
      return value.replace(/\(([a-z_]+)\)\s*$/, (_match, basis: string) => `(${valueBasisLabel(basis)})`);
    default:
      return value;
  }
}

/**
 * Chronological activity log for the opportunity, newest first. Unknown
 * event fields fall back to a humanised field name rather than being hidden,
 * so new event types stay visible without a UI change.
 */
export function OpportunityTimeline({
  events,
  contacts,
}: {
  events: OpportunityEvent[];
  contacts: { id: string; fullName: string }[];
}) {
  const contactNames = new Map(contacts.map((contact) => [contact.id, contact.fullName]));
  // Repo returns oldest-first; show newest first (reverse preserves order for ties).
  const ordered = [...events].reverse();

  return (
    <Card id="activity">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <History className="h-4 w-4 text-muted-foreground" />
              Activity timeline
            </CardTitle>
            <CardDescription>
              Every recorded change to this opportunity, newest first.
            </CardDescription>
          </div>
          <Badge variant="muted" className="tabular-nums">
            {events.length}
          </Badge>
        </div>
      </CardHeader>
      <CardContent>
        {ordered.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed px-4 py-8 text-center">
            <History className="mb-2 h-7 w-7 text-muted-foreground/30" />
            <p className="text-sm font-medium text-muted-foreground">No activity recorded yet.</p>
            <p className="mt-1 max-w-md text-xs text-muted-foreground/70">
              Stage moves, value edits, contact changes, quotation changes and order closures will appear here
              as they happen.
            </p>
          </div>
        ) : (
          <ol className="relative ml-1 space-y-4 border-l border-border/70 pl-4">
            {ordered.map((event) => {
              const field = String(event.field ?? "");
              const oldDisplay = mapEventValue(field, event.oldValue, contactNames);
              const newDisplay = mapEventValue(field, event.newValue, contactNames);
              return (
                <li key={event.id} className="relative">
                  <span
                    className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-primary/80 ring-2 ring-background"
                    aria-hidden="true"
                  />
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <span className="text-[13px] font-medium">{eventLabel(field)}</span>
                    <time
                      dateTime={event.createdAt}
                      className="text-[11px] tabular-nums text-muted-foreground"
                    >
                      {formatDate(event.createdAt)}
                    </time>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                    {oldDisplay !== null && (
                      <>
                        <span className="max-w-full break-words rounded bg-secondary/70 px-1.5 py-0.5 text-muted-foreground">
                          {oldDisplay}
                        </span>
                        <span className="text-muted-foreground/60" aria-label="changed to">
                          →
                        </span>
                      </>
                    )}
                    {newDisplay !== null ? (
                      <span className="max-w-full break-words rounded bg-secondary px-1.5 py-0.5 text-foreground/90">
                        {newDisplay}
                      </span>
                    ) : oldDisplay !== null ? (
                      <span className="text-muted-foreground/70">cleared</span>
                    ) : (
                      <span className="text-muted-foreground/60">No value recorded</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
