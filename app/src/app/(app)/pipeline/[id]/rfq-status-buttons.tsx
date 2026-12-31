"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setRfqStatusAction } from "@/server/actions";
import { Button } from "@/components/ui/button";
import {
  RFQ_NEXT_STATUSES,
  RFQ_STATUS_LABELS,
  isRfqStatusValue,
  type RfqStatusValue,
} from "@/lib/rfq";
import { uiErrorMessage } from "./opportunity-ui";

/** Action verb derived from the shared status label, e.g. "Mark as responded". */
function actionLabel(status: RfqStatusValue): string {
  return `Mark as ${RFQ_STATUS_LABELS[status].toLowerCase()}`;
}

/**
 * Forward-only status controls for one RFQ. Availability comes from
 * `RFQ_NEXT_STATUSES`, so terminal states (expired / withdrawn) render
 * nothing. Only mounted for editors; sales users never receive these buttons.
 */
export function RfqStatusButtons({
  opportunityId,
  rfqId,
  currentStatus,
}: {
  opportunityId: string;
  rfqId: string;
  currentStatus: string;
}) {
  const router = useRouter();
  const [pendingStatus, setPendingStatus] = useState<RfqStatusValue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const nextStatuses: RfqStatusValue[] = isRfqStatusValue(currentStatus)
    ? RFQ_NEXT_STATUSES[currentStatus]
    : [];
  if (nextStatuses.length === 0) return null;

  const busy = isPending || pendingStatus !== null;

  const move = (nextStatus: RfqStatusValue) => {
    setError(null);
    setPendingStatus(nextStatus);
    startTransition(async () => {
      try {
        const result = await setRfqStatusAction(opportunityId, rfqId, nextStatus);
        if (result.error) {
          setError(result.error);
          return;
        }
        router.refresh();
      } catch (err) {
        setError(uiErrorMessage(err, "Could not update the RFQ status. Please try again."));
      } finally {
        setPendingStatus(null);
      }
    });
  };

  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <div className="flex flex-wrap items-center gap-1">
        {nextStatuses.map((nextStatus) => {
          const label = RFQ_STATUS_LABELS[nextStatus];
          return (
            <Button
              key={nextStatus}
              type="button"
              size="sm"
              variant={nextStatus === "responded" ? "default" : "outline"}
              className={
                nextStatus === "withdrawn"
                  ? "h-7 border-destructive/40 px-2.5 text-[11px] text-destructive hover:bg-destructive/10 hover:text-destructive"
                  : "h-7 px-2.5 text-[11px]"
              }
              disabled={busy}
              onClick={() => move(nextStatus)}
              title={`Move RFQ to ${label}`}
            >
              {pendingStatus === nextStatus ? "Saving…" : actionLabel(nextStatus)}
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
