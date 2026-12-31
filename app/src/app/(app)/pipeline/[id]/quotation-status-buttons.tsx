"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setQuotationStatusAction } from "@/server/actions";
import { Button } from "@/components/ui/button";
import {
  QUOTATION_NEXT_STATUSES,
  QUOTATION_STATUS_LABELS,
  type QuotationStatusValue,
} from "@/lib/quotation";
import { uiErrorMessage } from "./opportunity-ui";

/** Short action verbs for each forward-only quotation status move. */
const ACTION_LABELS: Record<QuotationStatusValue, string> = {
  draft: "Draft",
  submitted: "Submit",
  under_negotiation: "Negotiate",
  accepted: "Accept",
  rejected: "Reject",
  expired: "Mark expired",
};

/**
 * Forward-only status controls for one quotation. Renders nothing for
 * terminal statuses (accepted / rejected / expired). Only mounted for
 * editors; sales users never receive these buttons.
 */
export function QuotationStatusButtons({
  opportunityId,
  quotationId,
  currentStatus,
}: {
  opportunityId: string;
  quotationId: string;
  currentStatus: QuotationStatusValue;
}) {
  const router = useRouter();
  const [pendingStatus, setPendingStatus] = useState<QuotationStatusValue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const nextStatuses = QUOTATION_NEXT_STATUSES[currentStatus] ?? [];
  if (nextStatuses.length === 0) return null;

  const busy = isPending || pendingStatus !== null;

  const move = (nextStatus: QuotationStatusValue) => {
    setError(null);
    setPendingStatus(nextStatus);
    startTransition(async () => {
      try {
        const result = await setQuotationStatusAction(opportunityId, quotationId, nextStatus);
        if (result.error) {
          setError(result.error);
          return;
        }
        router.refresh();
      } catch (err) {
        setError(uiErrorMessage(err, "Could not update the quotation status. Please try again."));
      } finally {
        setPendingStatus(null);
      }
    });
  };

  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <div className="flex flex-wrap items-center gap-1">
        {nextStatuses.map((nextStatus) => {
          const label = QUOTATION_STATUS_LABELS[nextStatus];
          return (
            <Button
              key={nextStatus}
              type="button"
              size="sm"
              variant={nextStatus === "accepted" ? "default" : "outline"}
              className={
                nextStatus === "rejected"
                  ? "h-7 border-destructive/40 px-2.5 text-[11px] text-destructive hover:bg-destructive/10 hover:text-destructive"
                  : "h-7 px-2.5 text-[11px]"
              }
              disabled={busy}
              onClick={() => move(nextStatus)}
              title={`Move quotation to ${label}`}
            >
              {pendingStatus === nextStatus ? "Saving…" : ACTION_LABELS[nextStatus]}
            </Button>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="max-w-xs text-right text-[11px] text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
