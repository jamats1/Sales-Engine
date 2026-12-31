/**
 * Presentation helpers shared by the opportunity workspace's server and
 * client components. Pure constants/functions only — safe in either
 * environment (no server imports, no DB access).
 */

import type {
  DemandClass,
  OpportunityOrigin,
  OpportunityStage,
  ValueBasis,
} from "@/server/db/types";
import { RFQ_STATUS_LABELS, isRfqStatusValue } from "@/lib/rfq";

// RFQ status labels/availability live in @/lib/rfq so the server workflow and
// the workspace UI can never drift apart. Re-exported for existing imports.
export { RFQ_STATUS_LABELS };

export type BadgeTone =
  | "default"
  | "secondary"
  | "destructive"
  | "outline"
  | "success"
  | "warning"
  | "muted";

/** Canonical stage order used by the pipeline list and stage picker. */
export const STAGES: OpportunityStage[] = [
  "discovered",
  "researching",
  "qualified",
  "contact_identified",
  "contact_approved",
  "outreach_ready",
  "rfq_received",
  "sourcing",
  "supplier_matched",
  "quotation_submitted",
  "negotiation",
  "purchase_order",
  "won",
  "lost",
];

export const STAGE_LABELS: Record<OpportunityStage, string> = {
  discovered: "Discovered",
  researching: "Researching",
  qualified: "Qualified",
  contact_identified: "Contact identified",
  contact_approved: "Contact approved",
  outreach_ready: "Outreach ready",
  rfq_received: "RFQ received",
  sourcing: "Sourcing",
  supplier_matched: "Supplier matched",
  quotation_submitted: "Quotation submitted",
  negotiation: "Negotiation",
  purchase_order: "Purchase order",
  won: "Won",
  lost: "Lost",
};

export const ORIGIN_LABELS: Record<OpportunityOrigin, string> = {
  contract_driven: "Contract-driven",
  independent_demand: "Independent demand",
  vendor_registration: "Vendor registration",
  manual: "Manual",
  email_reply: "Email reply",
};

export const DEMAND_LABELS: Record<DemandClass, string> = {
  confirmed: "Confirmed",
  publicly_announced: "Publicly announced",
  inferred: "Inferred",
  potential: "Potential",
};

export const VALUE_BASIS_LABELS: Record<ValueBasis, string> = {
  rfq: "RFQ",
  quotation: "Quotation",
  published_price: "Published price",
  manual_estimate: "Manual estimate",
};

export const VALUE_BASIS_OPTIONS: { value: ValueBasis; label: string }[] = [
  { value: "rfq", label: VALUE_BASIS_LABELS.rfq },
  { value: "quotation", label: VALUE_BASIS_LABELS.quotation },
  { value: "published_price", label: VALUE_BASIS_LABELS.published_price },
  { value: "manual_estimate", label: VALUE_BASIS_LABELS.manual_estimate },
];

/** Humanise an arbitrary snake_case / kebab-case token for display. */
export function humanizeToken(value: string): string {
  const cleaned = value.replace(/[_-]+/g, " ").trim();
  if (!cleaned) return "";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function stageLabel(stage: string): string {
  return STAGE_LABELS[stage as OpportunityStage] ?? humanizeToken(stage);
}

export function originLabel(origin: string): string {
  return ORIGIN_LABELS[origin as OpportunityOrigin] ?? humanizeToken(origin);
}

export function demandLabel(demand: string): string {
  return DEMAND_LABELS[demand as DemandClass] ?? humanizeToken(demand);
}

export function valueBasisLabel(basis: string): string {
  return VALUE_BASIS_LABELS[basis as ValueBasis] ?? humanizeToken(basis);
}

export function rfqStatusLabel(status: string): string {
  return isRfqStatusValue(status) ? RFQ_STATUS_LABELS[status] : humanizeToken(status);
}

export function demandTone(demand: string): BadgeTone {
  if (demand === "confirmed") return "success";
  if (demand === "publicly_announced") return "default";
  return "secondary";
}

export function stageTone(stage: string): BadgeTone {
  if (stage === "won") return "success";
  if (stage === "lost") return "destructive";
  return "outline";
}

export function originTone(origin: string): BadgeTone {
  return origin === "contract_driven" ? "default" : "outline";
}

export function quotationStatusTone(status: string): BadgeTone {
  switch (status) {
    case "submitted":
      return "default";
    case "under_negotiation":
      return "warning";
    case "accepted":
      return "success";
    case "rejected":
      return "destructive";
    case "draft":
    case "expired":
      return "muted";
    default:
      return "outline";
  }
}

export function rfqStatusTone(status: string): BadgeTone {
  switch (status) {
    case "in_preparation":
      return "warning";
    case "responded":
      return "success";
    case "expired":
      return "muted";
    case "withdrawn":
      return "destructive";
    case "received":
    default:
      return "outline";
  }
}

const MONEY_FIXED = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const MONEY_COMPACT = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const QUANTITY_FORMAT = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 4,
});

/** Format an amount with two decimal places (line items, totals, orders). */
export function formatMoney(value: number): string {
  return Number.isFinite(value) ? MONEY_FIXED.format(value) : "—";
}

/** Format a money amount without forced trailing zeros (estimates, targets). */
export function formatMoneyCompact(value: number): string {
  return Number.isFinite(value) ? MONEY_COMPACT.format(value) : "—";
}

export function formatQuantity(value: number): string {
  return Number.isFinite(value) ? QUANTITY_FORMAT.format(value) : "—";
}

/** Prefix a pre-formatted amount with its currency code when one is known. */
export function withCurrency(currency: string | null | undefined, formatted: string): string {
  const code = currency?.trim();
  return code ? `${code} ${formatted}` : formatted;
}

export function moneyWithCurrency(
  currency: string | null | undefined,
  value: number | null | undefined,
  opts?: { compact?: boolean },
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return withCurrency(currency, opts?.compact ? formatMoneyCompact(value) : formatMoney(value));
}

/** Short, human-quotable reference for a UUID-backed row. */
export function shortRef(id: string): string {
  return id.slice(0, 8);
}

/** YYYY-MM-DD in UTC for date-only fields such as target delivery dates. */
export function formatDay(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-GB", { dateStyle: "medium", timeZone: "UTC" });
}

/** Render unknown structured values (RFQ specifications/quantities) gracefully. */
export function formatStructuredValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value.trim() || "—";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    const parts = value.map((entry) => formatStructuredValue(entry)).filter((part) => part !== "—");
    return parts.length > 0 ? parts.join(", ") : "—";
  }
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return "—";
    }
  }
  return String(value);
}

/**
 * Extract a safe message from an error thrown by a server action. Next.js
 * masks thrown server-action messages in production; fall back to a clear
 * generic message rather than showing the framework's mask text.
 */
export function uiErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error) {
    const message = err.message.trim();
    if (message && !/an error occurred in the server/i.test(message)) return message;
  }
  if (typeof err === "string" && err.trim()) return err.trim();
  return fallback;
}
