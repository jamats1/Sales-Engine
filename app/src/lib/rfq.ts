/**
 * RFQ workflow constants shared by the workspace UI and server actions.
 *
 * RFQs are logged automatically from qualifying email replies or manually
 * recorded by an editor. Status moves are forward-only; no status can be
 * reopened from this workflow.
 */

export type RfqStatusValue = "received" | "in_preparation" | "responded" | "expired" | "withdrawn";

export const RFQ_STATUS_LABELS: Record<RfqStatusValue, string> = {
  received: "Received",
  in_preparation: "In preparation",
  responded: "Responded",
  expired: "Expired",
  withdrawn: "Withdrawn",
};

export const RFQ_NEXT_STATUSES: Record<RfqStatusValue, RfqStatusValue[]> = {
  received: ["in_preparation", "responded", "expired", "withdrawn"],
  in_preparation: ["responded", "expired", "withdrawn"],
  responded: ["expired", "withdrawn"],
  expired: [],
  withdrawn: [],
};

export function isRfqStatusValue(value: string): value is RfqStatusValue {
  return Object.prototype.hasOwnProperty.call(RFQ_STATUS_LABELS, value);
}
