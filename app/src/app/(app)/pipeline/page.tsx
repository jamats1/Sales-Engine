import Link from "next/link";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { transitionOpportunityStageAction, closeOpportunityWonAction } from "@/server/actions";
import { pickQuotationForPrefill } from "@/server/pipeline/opportunities";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/utils";
import type { OpportunityStage } from "@/server/db/types";
import { Briefcase, TrendingUp, CheckCircle2, XCircle, AlertCircle, ArrowRight, Plus } from "lucide-react";

export const dynamic = "force-dynamic";

const STAGES: OpportunityStage[] = [
  "discovered", "researching", "qualified", "contact_identified", "contact_approved",
  "outreach_ready", "rfq_received", "sourcing", "supplier_matched",
  "quotation_submitted", "negotiation", "purchase_order", "won", "lost",
];

const ORIGIN_LABEL: Record<string, string> = {
  contract_driven: "Contract-driven",
  independent_demand: "Independent",
  vendor_registration: "Vendor reg.",
  manual: "Manual",
  email_reply: "Email reply",
};

interface SearchParams { stage?: string; origin?: string }

export default async function PipelinePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requireAppContext();
  const sp = await searchParams;
  const repo = getRepository();
  const canEdit = ctx.brand.role !== "sales";

  const stageFilter = STAGES.includes(sp.stage as OpportunityStage) ? (sp.stage as OpportunityStage) : undefined;
  const originFilter = ["contract_driven", "independent_demand", "vendor_registration", "manual", "email_reply"]
    .includes(sp.origin ?? "") ? (sp.origin as "contract_driven" | "independent_demand" | "vendor_registration" | "manual" | "email_reply") : undefined;

  const [filtered, all, companies] = await Promise.all([
    repo.listOpportunities(ctx.brand.id, { stage: stageFilter, origin: originFilter, limit: 200 }),
    repo.listOpportunities(ctx.brand.id, { limit: 500 }),
    repo.listBrandCompanies(ctx.brand.id, { limit: 1000 }),
  ]);
  const companyName = new Map(companies.items.map((c) => [c.id, c.displayName]));

  const activeOpportunities = filtered.items.filter((o) => !["won", "lost"].includes(o.stage));
  const prefillByOpportunity = new Map(
    await Promise.all(activeOpportunities.map(async (o) => {
      const quotes = await repo.listQuotations(ctx.brand.id, o.id);
      return [o.id, pickQuotationForPrefill(quotes)] as const;
    })),
  );

  const byStage = new Map<string, number>();
  const byOrigin = new Map<string, number>();
  const byDemand = new Map<string, number>();
  for (const o of all.items) {
    byStage.set(o.stage, (byStage.get(o.stage) ?? 0) + 1);
    byOrigin.set(o.origin, (byOrigin.get(o.origin) ?? 0) + 1);
    byDemand.set(o.demandClass, (byDemand.get(o.demandClass) ?? 0) + 1);
  }

  async function stageAction(opportunityId: string, formData: FormData) {
    "use server";
    const fd = new FormData();
    fd.set("opportunityId", opportunityId);
    fd.set("stage", String(formData.get("stage") ?? ""));
    await transitionOpportunityStageAction(fd);
  }

  async function markWonAction(opportunityId: string, formData: FormData) {
    "use server";
    const fd = new FormData();
    fd.set("opportunityId", opportunityId);
    fd.set("value", String(formData.get("value") ?? ""));
    fd.set("currency", String(formData.get("currency") ?? ""));
    fd.set("notes", String(formData.get("notes") ?? ""));
    await closeOpportunityWonAction(fd);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 shadow-sm">
            <Briefcase className="h-5 w-5 text-emerald-400" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Commercial Pipeline</h1>
            <p className="text-sm text-muted-foreground">
              <span className="font-medium tabular-nums">{all.items.length}</span> opportunities in <span className="font-medium">{ctx.brand.name}</span>
            </p>
          </div>
        </div>
        {canEdit && (
          <Link href="/pipeline/new" className={buttonVariants({ size: "sm" })}>
            <Plus className="h-4 w-4" />
            New opportunity
          </Link>
        )}
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Open opportunities" value={all.items.filter((o) => !["won", "lost"].includes(o.stage)).length} icon={TrendingUp} />
        <StatCard label="Contract-driven" value={byOrigin.get("contract_driven") ?? 0} />
        <StatCard label="Independent demand" value={byOrigin.get("independent_demand") ?? 0} />
        <StatCard label="Confirmed demand" value={byDemand.get("confirmed") ?? 0} highlight={(byDemand.get("confirmed") ?? 0) > 0} />
        <StatCard label="Won" value={byStage.get("won") ?? 0} icon={CheckCircle2} tint="emerald" />
        <StatCard label="Lost" value={byStage.get("lost") ?? 0} icon={XCircle} tint="destructive" />
      </div>

      {/* Filters */}
      <form method="GET" className="flex flex-wrap items-end gap-2 text-sm">
        <label className="text-xs text-muted-foreground">Stage
          <select name="stage" defaultValue={sp.stage ?? ""} className="ml-1 h-8 rounded-md border border-input bg-background px-2 text-[12px]">
            <option value="">any</option>
            {STAGES.map((s) => <option key={s} value={s}>{s.replaceAll("_", " ")}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted-foreground">Origin
          <select name="origin" defaultValue={sp.origin ?? ""} className="ml-1 h-8 rounded-md border border-input bg-background px-2 text-[12px]">
            <option value="">any</option>
            {Object.entries(ORIGIN_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <Button type="submit" size="sm" variant="secondary" className="h-8 text-xs">Filter</Button>
      </form>

      {/* Opportunities table */}
      <Card>
        <CardHeader className="border-b px-5 py-3">
          <CardTitle className="text-sm font-semibold">Opportunities ({filtered.total})</CardTitle>
          <CardDescription>
            Fit is capped by demand evidence; confidence measures evidence completeness separately.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {filtered.items.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
              <Briefcase className="mb-2 h-8 w-8 text-muted-foreground/30" />
              {all.items.length === 0 ? (
                <>
                  <p className="text-sm font-medium text-muted-foreground">No opportunities yet.</p>
                  <p className="mt-1 max-w-xl text-xs text-muted-foreground/70">
                    They are created from product requirements, vendor-registration programmes, or a qualifying email reply (RFQ, interest, a meeting request).
                    {canEdit ? " You can also add a manual opportunity for a buyer you already know." : ""}
                  </p>
                  {canEdit && (
                    <Link href="/pipeline/new" className={buttonVariants({ size: "sm", className: "mt-4" })}>
                      <Plus className="h-4 w-4" />
                      New opportunity
                    </Link>
                  )}
                </>
              ) : (
                <>
                  <p className="text-sm font-medium text-muted-foreground">No opportunities match these filters.</p>
                  <p className="mt-1 text-xs text-muted-foreground/70">
                    Try a different stage or origin, or clear the filters to see every opportunity in the pipeline.
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <Link href="/pipeline" className={buttonVariants({ variant: "outline", size: "sm" })}>
                      Clear filters
                    </Link>
                    {canEdit && (
                      <Link href="/pipeline/new" className={buttonVariants({ size: "sm" })}>
                        <Plus className="h-4 w-4" />
                        New opportunity
                      </Link>
                    )}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto p-2">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="pl-3">Buyer</th>
                    <th>Origin</th>
                    <th>Demand</th>
                    <th>Fit / Conf.</th>
                    <th>Est. value</th>
                    <th>Next action</th>
                    <th>Stage</th>
                    {canEdit && <th className="pr-3 text-right">Move to</th>}
                  </tr>
                </thead>
                <tbody>
                  {filtered.items.map((o) => (
                    <tr key={o.id}>
                      <td className="pl-3 max-w-48">
                        <Link href={`/companies/${o.buyerCompanyId}`} className="text-[13px] font-medium text-primary hover:underline">
                          {companyName.get(o.buyerCompanyId) ?? "Unknown buyer"}
                        </Link>
                        <div className="text-[11px] text-muted-foreground tabular-nums">{formatDate(o.createdAt)}</div>
                        <Link
                          href={`/pipeline/${o.id}`}
                          className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                        >
                          Open workspace
                          <ArrowRight className="h-3 w-3" />
                        </Link>
                      </td>
                      <td>
                        <Badge variant={o.origin === "contract_driven" ? "default" : "outline"} className="text-[11px]">
                          {ORIGIN_LABEL[o.origin] ?? o.origin}
                        </Badge>
                      </td>
                      <td>
                        <Badge variant={o.demandClass === "confirmed" ? "success" : o.demandClass === "publicly_announced" ? "default" : "secondary"} className="text-[11px]">
                          {o.demandClass.replaceAll("_", " ")}
                        </Badge>
                      </td>
                      <td className="text-xs tabular-nums">
                        {o.commercialFit !== null ? (
                          <span className="font-medium">{o.commercialFit.toFixed(0)}</span>
                        ) : <span className="text-muted-foreground/50">—</span>}
                        {" / "}
                        {o.confidence !== null ? `${Math.round(o.confidence * 100)}%` : "—"}
                      </td>
                      <td className="text-xs tabular-nums">
                        {o.estimatedValue !== null ? (
                          <>
                            <div className="font-medium">{o.currency ?? ""} {o.estimatedValue.toLocaleString()}</div>
                            <div className="text-[10px] text-muted-foreground">{o.valueBasis?.replaceAll("_", " ")}</div>
                          </>
                        ) : <span className="text-muted-foreground/50">—</span>}
                      </td>
                      <td className="max-w-48 pr-3 text-xs text-muted-foreground truncate">{o.nextAction ?? "—"}</td>
                      <td>
                        <span className="inline-flex items-center gap-1.5">
                          {o.stage === "won" ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                          ) : o.stage === "lost" ? (
                            <XCircle className="h-3.5 w-3.5 text-destructive" />
                          ) : (
                            <AlertCircle className="h-3.5 w-3.5 text-muted-foreground/40" />
                          )}
                          <Badge variant={["won"].includes(o.stage) ? "success" : ["lost"].includes(o.stage) ? "destructive" : "outline"} className="text-[11px]">
                            {o.stage.replaceAll("_", " ")}
                          </Badge>
                        </span>
                        {o.humanDecisionAt && (
                          <div className="mt-0.5 text-[10px] text-muted-foreground">decided {formatDate(o.humanDecisionAt)}</div>
                        )}
                      </td>
                      {canEdit && (
                        <td className="whitespace-nowrap pr-3 text-right">
                          {!["won", "lost"].includes(o.stage) && (
                            <div className="flex flex-col items-end gap-1">
                              <form action={stageAction.bind(null, o.id)} className="flex items-center justify-end gap-1">
                                <select name="stage" defaultValue="" className="h-7 rounded-md border border-input bg-background px-1.5 text-[11px]">
                                  <option value="" disabled>stage…</option>
                                  {STAGES.filter((s) => s !== o.stage && s !== "won").map((s) => (
                                    <option key={s} value={s}>{s.replaceAll("_", " ")}</option>
                                  ))}
                                </select>
                                <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]">
                                  <CheckCircle2 className="mr-1 h-3 w-3 text-emerald-500" /> Move
                                </Button>
                              </form>
                              <form action={markWonAction.bind(null, o.id)} className="flex items-center justify-end gap-1">
                                <input
                                  name="value" type="number" required min="0.01" step="0.01"
                                  defaultValue={prefillByOpportunity.get(o.id)?.totalAmount ?? undefined}
                                  placeholder="value"
                                  className="h-7 w-20 rounded-md border border-input bg-background px-1.5 text-[11px]"
                                />
                                <input
                                  name="currency"
                                  defaultValue={prefillByOpportunity.get(o.id)?.currency ?? o.currency ?? ""}
                                  placeholder="ccy"
                                  className="h-7 w-14 rounded-md border border-input bg-background px-1.5 text-[11px]"
                                />
                                <input
                                  name="notes" placeholder="notes (optional)"
                                  className="h-7 w-24 rounded-md border border-input bg-background px-1.5 text-[11px]"
                                />
                                <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]">
                                  <CheckCircle2 className="mr-1 h-3 w-3 text-emerald-500" /> Mark Won
                                </Button>
                              </form>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function StatCard({ label, value, highlight, icon: Icon, tint }: { label: string; value: number; highlight?: boolean; icon?: typeof TrendingUp; tint?: string }) {
  const tintCls = tint === "emerald" ? "text-emerald-500" : tint === "destructive" ? "text-destructive" : "text-muted-foreground/60";
  return (
    <Card className={highlight ? "border-amber-400/50 shadow-sm" : undefined}>
      <CardContent className="p-3">
        <div className="flex items-center gap-2">
          {Icon && <Icon className={`h-4 w-4 ${tintCls}`} />}
          <div className="text-xl font-semibold tabular-nums">{value}</div>
        </div>
        <div className="mt-0.5 text-[11px] text-muted-foreground">{label}</div>
      </CardContent>
    </Card>
  );
}
