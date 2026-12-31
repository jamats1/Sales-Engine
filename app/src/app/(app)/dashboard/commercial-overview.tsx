import Link from "next/link";
import type { ReactNode } from "react";
import {
  ArrowRight,
  Briefcase,
  CircleDollarSign,
  Megaphone,
  Plus,
  Reply,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/utils";
import type { CommercialOpportunity } from "@/server/db/types";

export interface OrderTotal {
  currency: string;
  total: number;
}

export type DashboardOpportunity = Pick<
  CommercialOpportunity,
  "id" | "buyerCompanyId" | "stage" | "estimatedValue" | "currency" | "nextAction" | "createdAt"
>;

const MONEY_FORMAT = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const VALUE_FORMAT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const COUNT_FORMAT = new Intl.NumberFormat("en-US");

function formatMoney(value: number): string {
  return Number.isFinite(value) ? MONEY_FORMAT.format(value) : "—";
}

function formatEstimate(value: number): string {
  return Number.isFinite(value) ? VALUE_FORMAT.format(value) : "—";
}

const STAGE_LABELS: Record<string, string> = {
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

function stageLabel(stage: string): string {
  return STAGE_LABELS[stage] ?? stage.replaceAll("_", " ");
}

function stageTone(stage: string): "success" | "destructive" | "outline" {
  if (stage === "won") return "success";
  if (stage === "lost") return "destructive";
  return "outline";
}

function PulseTile({
  kpi,
  label,
  href,
  icon: Icon,
  tint,
  value,
  valueText,
  hint,
}: {
  kpi: string;
  label: string;
  href: string;
  icon: typeof Briefcase;
  tint: string;
  value: ReactNode;
  valueText: string;
  hint: string;
}) {
  return (
    <Link
      href={href}
      data-kpi={kpi}
      data-kpi-value={valueText}
      data-kpi-href={href}
      className="group block bg-card p-4 transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Icon className={`h-3.5 w-3.5 shrink-0 ${tint}`} />
          <span className="kpi-label">{label}</span>
        </div>
        <ArrowRight
          className="h-3.5 w-3.5 shrink-0 text-muted-foreground/40 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
          aria-hidden="true"
        />
      </div>
      <div className="kpi-value mt-2">{value}</div>
      <div className="mt-1.5 text-[11px] text-muted-foreground">{hint}</div>
    </Link>
  );
}

/**
 * Commercial pulse: four revenue-loop KPIs for the Overview. Revenue is shown
 * per currency from recorded orders only — "—" with an explicit hint when no
 * orders exist, never a misleading zero. Each tile links into its workspace.
 */
export function CommercialPulse({
  openCount,
  wonCount,
  lostCount,
  totalCount,
  orderTotals,
  activeCampaigns,
  totalCampaigns,
  replies,
}: {
  openCount: number;
  wonCount: number;
  lostCount: number;
  totalCount: number;
  orderTotals: OrderTotal[];
  activeCampaigns: number;
  totalCampaigns: number;
  replies: number;
}) {
  const currencies = orderTotals.filter((entry) => Number.isFinite(entry.total));
  const single = currencies.length === 1 ? currencies[0] : null;

  const revenueValue: ReactNode =
    currencies.length === 0 ? (
      <span className="text-muted-foreground/70">—</span>
    ) : single ? (
      `${single.currency} ${formatMoney(single.total)}`
    ) : (
      <span className="flex flex-col gap-0.5 text-lg leading-tight">
        {currencies.map((entry) => (
          <span key={entry.currency}>{`${entry.currency} ${formatMoney(entry.total)}`}</span>
        ))}
      </span>
    );

  const revenueText =
    currencies.length === 0
      ? "—"
      : currencies.map((entry) => `${entry.currency} ${formatMoney(entry.total)}`).join(" | ");
  const revenueHint =
    currencies.length === 0
      ? "No orders recorded yet"
      : currencies.length === 1
        ? "Closed-won order value"
        : `Closed-won value across ${currencies.length} currencies`;
  const openHint =
    totalCount === 0
      ? "No opportunities yet"
      : `${COUNT_FORMAT.format(wonCount)} won · ${COUNT_FORMAT.format(lostCount)} lost`;

  return (
    <Card className="overflow-hidden" data-section="commercial-pulse">
      <CardHeader className="border-b px-5 py-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <TrendingUp className="h-4 w-4 text-emerald-400" /> Commercial pulse
            </CardTitle>
            <CardDescription>Opportunities, closed-won revenue, campaigns and replies at a glance</CardDescription>
          </div>
          <Link
            href="/pipeline"
            className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            Open pipeline <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        <div className="grid gap-px bg-border sm:grid-cols-2 lg:grid-cols-4">
          <PulseTile
            kpi="open-opportunities"
            label="Open opportunities"
            href="/pipeline"
            icon={Briefcase}
            tint="text-sky-400"
            value={COUNT_FORMAT.format(openCount)}
            valueText={String(openCount)}
            hint={openHint}
          />
          <PulseTile
            kpi="closed-won-revenue"
            label="Closed-won revenue"
            href="/analytics"
            icon={CircleDollarSign}
            tint="text-emerald-400"
            value={revenueValue}
            valueText={revenueText}
            hint={revenueHint}
          />
          <PulseTile
            kpi="active-campaigns"
            label="Active campaigns"
            href="/campaigns"
            icon={Megaphone}
            tint="text-violet-400"
            value={COUNT_FORMAT.format(activeCampaigns)}
            valueText={String(activeCampaigns)}
            hint={`of ${COUNT_FORMAT.format(totalCampaigns)} total campaigns`}
          />
          <PulseTile
            kpi="replies"
            label="Replies"
            href="/inbox"
            icon={Reply}
            tint="text-amber-400"
            value={COUNT_FORMAT.format(replies)}
            valueText={String(replies)}
            hint="Buyer replies recorded"
          />
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * Recent opportunities: the five newest opportunities with buyer, readable
 * stage, estimated value (or "Not set"), next action and a workspace link.
 * Empty state is role-aware: editors get a "Create opportunity" CTA; sales
 * users get read-only guidance.
 */
export function RecentOpportunities({
  opportunities,
  companyNames,
  canEdit,
  brandName,
}: {
  opportunities: DashboardOpportunity[];
  companyNames: Record<string, string>;
  canEdit: boolean;
  brandName: string;
}) {
  const rows = opportunities.slice(0, 5);

  return (
    <Card data-section="recent-opportunities">
      <CardHeader className="border-b px-5 py-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Briefcase className="h-4 w-4 text-emerald-400" /> Recent opportunities
            </CardTitle>
            <CardDescription>
              {`Newest opportunities in ${brandName} — stage, estimated value and next action`}
            </CardDescription>
          </div>
          <Link href="/pipeline" className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
            View pipeline <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {rows.length === 0 ? (
          <div
            className="flex flex-col items-center justify-center px-4 py-10 text-center"
            data-empty="recent-opportunities"
          >
            <Briefcase className="mb-2 h-8 w-8 text-muted-foreground/30" />
            <p className="text-sm font-medium text-muted-foreground">No opportunities yet</p>
            {canEdit ? (
              <>
                <p className="mt-1 max-w-md text-xs text-muted-foreground/70">
                  Create your first opportunity to start tracking the revenue loop — from first contact to
                  closed-won order.
                </p>
                <Link
                  href="/pipeline/new"
                  className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
                >
                  <Plus className="h-3.5 w-3.5" /> Create opportunity
                </Link>
              </>
            ) : (
              <p className="mt-1 max-w-md text-xs text-muted-foreground/70">
                Your role is read-only. Opportunities created by the team will appear here as they are added.
              </p>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto p-2">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="pl-3">Buyer</th>
                  <th>Stage</th>
                  <th>Estimated value</th>
                  <th>Next action</th>
                  <th className="pr-3 text-right">Open</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((opportunity) => {
                  const buyer = companyNames[opportunity.buyerCompanyId] ?? "Unknown buyer";
                  const hasValue = opportunity.estimatedValue !== null && Number.isFinite(opportunity.estimatedValue);
                  const estimate = hasValue
                    ? `${opportunity.currency ? `${opportunity.currency} ` : ""}${formatEstimate(opportunity.estimatedValue as number)}`
                    : "Not set";
                  const nextAction = opportunity.nextAction?.trim() ?? "";
                  return (
                    <tr
                      key={opportunity.id}
                      data-opportunity={opportunity.id}
                      data-stage={opportunity.stage}
                    >
                      <td className="pl-3">
                        <Link
                          href={`/pipeline/${opportunity.id}`}
                          className="text-[13px] font-medium text-primary hover:underline"
                        >
                          {buyer}
                        </Link>
                        <div className="text-[11px] text-muted-foreground tabular-nums">
                          {formatDate(opportunity.createdAt)}
                        </div>
                      </td>
                      <td>
                        <Badge variant={stageTone(opportunity.stage)} className="text-[11px]">
                          {stageLabel(opportunity.stage)}
                        </Badge>
                      </td>
                      <td className="whitespace-nowrap text-xs tabular-nums">
                        {hasValue ? (
                          <span className="font-medium">{estimate}</span>
                        ) : (
                          <span className="text-muted-foreground/60">Not set</span>
                        )}
                      </td>
                      <td className="max-w-64 text-xs text-muted-foreground">
                        {nextAction ? (
                          <span className="line-clamp-2" title={nextAction}>
                            {nextAction}
                          </span>
                        ) : (
                          <span className="text-muted-foreground/60">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap pr-3 text-right">
                        <Link
                          href={`/pipeline/${opportunity.id}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                          aria-label={`Open opportunity for ${buyer}`}
                        >
                          Open <ArrowRight className="h-3 w-3" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
