import Link from "next/link";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { transitionOpportunityStageAction } from "@/server/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/utils";
import type { OpportunityStage } from "@/server/db/types";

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
};

interface SearchParams { stage?: string; origin?: string }

export default async function PipelinePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requireAppContext();
  const sp = await searchParams;
  const repo = getRepository();
  const canEdit = ctx.brand.role !== "sales";

  const stageFilter = STAGES.includes(sp.stage as OpportunityStage) ? (sp.stage as OpportunityStage) : undefined;
  const originFilter = ["contract_driven", "independent_demand", "vendor_registration", "manual"]
    .includes(sp.origin ?? "") ? (sp.origin as "contract_driven" | "independent_demand" | "vendor_registration" | "manual") : undefined;

  const [filtered, all, companies] = await Promise.all([
    repo.listOpportunities(ctx.brand.id, { stage: stageFilter, origin: originFilter, limit: 200 }),
    repo.listOpportunities(ctx.brand.id, { limit: 500 }),
    repo.listBrandCompanies(ctx.brand.id, { limit: 1000 }),
  ]);
  const companyName = new Map(companies.items.map((c) => [c.id, c.displayName]));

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

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Commercial Pipeline — {ctx.brand.name}</h1>
        <p className="text-sm text-muted-foreground">
          One pipeline, two routes: contract-driven demand from awarded tenders and independent
          buyer demand. Stage transitions are human decisions — nothing advances automatically.
          Estimated values are our own potential sales only, never published contract values.
        </p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Open opportunities" value={all.items.filter((o) => !["won", "lost"].includes(o.stage)).length} />
        <StatCard label="Contract-driven" value={byOrigin.get("contract_driven") ?? 0} />
        <StatCard label="Independent demand" value={byOrigin.get("independent_demand") ?? 0} />
        <StatCard label="Confirmed demand" value={byDemand.get("confirmed") ?? 0} highlight={(byDemand.get("confirmed") ?? 0) > 0} />
        <StatCard label="Won" value={byStage.get("won") ?? 0} />
        <StatCard label="Lost" value={byStage.get("lost") ?? 0} />
      </div>

      {/* Filters */}
      <form method="GET" className="flex flex-wrap items-end gap-2 text-sm">
        <label className="text-xs text-muted-foreground">Stage
          <select name="stage" defaultValue={sp.stage ?? ""} className="ml-1 h-8 rounded-md border px-2">
            <option value="">any</option>
            {STAGES.map((s) => <option key={s} value={s}>{s.replaceAll("_", " ")}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted-foreground">Origin
          <select name="origin" defaultValue={sp.origin ?? ""} className="ml-1 h-8 rounded-md border px-2">
            <option value="">any</option>
            {Object.entries(ORIGIN_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <Button type="submit" size="sm" variant="secondary">Filter</Button>
      </form>

      {/* Opportunities table */}
      <Card>
        <CardHeader>
          <CardTitle>Opportunities ({filtered.total})</CardTitle>
          <CardDescription>
            Fit is capped by demand evidence (inferred ≤ 60, potential ≤ 40); confidence measures
            evidence completeness separately.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {filtered.items.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">
              No opportunities yet. They are created from product requirements (award ingestion,
              buyer research) or accepted vendor-registration programmes.
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="py-2 pl-6 font-medium">Buyer</th>
                  <th className="font-medium">Origin</th>
                  <th className="font-medium">Demand</th>
                  <th className="font-medium">Fit / Conf.</th>
                  <th className="font-medium">Est. value</th>
                  <th className="font-medium">Next action</th>
                  <th className="font-medium">Stage</th>
                  {canEdit && <th className="pr-6 font-medium">Move to</th>}
                </tr>
              </thead>
              <tbody>
                {filtered.items.map((o) => (
                  <tr key={o.id} className="border-b align-top last:border-0">
                    <td className="max-w-52 py-2 pl-6">
                      <Link href={`/companies/${o.buyerCompanyId}`} className="font-medium text-primary hover:underline">
                        {companyName.get(o.buyerCompanyId) ?? "Unknown buyer"}
                      </Link>
                      <div className="text-xs text-muted-foreground">{formatDate(o.createdAt)}</div>
                    </td>
                    <td className="pr-3">
                      <Badge variant={o.origin === "contract_driven" ? "default" : "outline"}>
                        {ORIGIN_LABEL[o.origin] ?? o.origin}
                      </Badge>
                    </td>
                    <td className="pr-3">
                      <Badge variant={o.demandClass === "confirmed" ? "success" : o.demandClass === "publicly_announced" ? "default" : "secondary"}>
                        {o.demandClass.replaceAll("_", " ")}
                      </Badge>
                    </td>
                    <td className="pr-3 text-xs">
                      {o.commercialFit !== null ? (
                        <span className="font-medium">{o.commercialFit.toFixed(0)}</span>
                      ) : <span className="text-muted-foreground">—</span>}
                      {" / "}
                      {o.confidence !== null ? `${Math.round(o.confidence * 100)}%` : "—"}
                    </td>
                    <td className="pr-3 text-xs">
                      {o.estimatedValue !== null ? (
                        <>
                          <div className="font-medium">
                            {o.currency ?? ""} {o.estimatedValue.toLocaleString()}
                          </div>
                          <div className="text-muted-foreground">{o.valueBasis?.replaceAll("_", " ")}</div>
                        </>
                      ) : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="max-w-48 pr-3 text-xs text-muted-foreground">{o.nextAction ?? "—"}</td>
                    <td className="pr-3">
                      <Badge variant={["won"].includes(o.stage) ? "success" : ["lost"].includes(o.stage) ? "destructive" : "outline"}>
                        {o.stage.replaceAll("_", " ")}
                      </Badge>
                      {o.humanDecisionAt && (
                        <div className="mt-0.5 text-xs text-muted-foreground">decided {formatDate(o.humanDecisionAt)}</div>
                      )}
                    </td>
                    {canEdit && (
                      <td className="whitespace-nowrap pr-6">
                        {!["won", "lost"].includes(o.stage) && (
                          <form action={stageAction.bind(null, o.id)} className="flex gap-1">
                            <select name="stage" defaultValue="" className="h-8 rounded-md border px-1 text-xs">
                              <option value="" disabled>stage…</option>
                              {STAGES.filter((s) => s !== o.stage).map((s) => (
                                <option key={s} value={s}>{s.replaceAll("_", " ")}</option>
                              ))}
                            </select>
                            <Button size="sm" variant="ghost">Move</Button>
                          </form>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function StatCard({ label, value, highlight }: { label: string; value: number; highlight?: boolean }) {
  return (
    <Card className={highlight ? "border-amber-400" : undefined}>
      <CardContent className="p-3">
        <div className="text-2xl font-semibold">{value}</div>
        <div className="text-xs text-muted-foreground">{label}</div>
      </CardContent>
    </Card>
  );
}
