import Link from "next/link";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { setSignalStatusAction } from "@/server/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/utils";
import { SignalForm } from "./signal-form";
import { Activity, CheckCircle2, XCircle, Clock, ExternalLink } from "lucide-react";

export const dynamic = "force-dynamic";

const CATEGORY_LABELS: Record<string, string> = {
  infrastructure_project: "Infrastructure project",
  factory_construction: "Factory construction",
  manufacturing_expansion: "Manufacturing expansion",
  government_tender: "Government tender",
  private_procurement: "Private procurement",
  equipment_replacement: "Equipment replacement",
  retail_expansion: "Retail expansion",
  product_launch: "Product launch",
  distribution_agreement: "Distribution agreement",
  import_sourcing: "Import / sourcing",
  new_brand_development: "New brand development",
  supplier_registration: "Supplier registration",
};

export default async function SignalsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const ctx = await requireAppContext();
  const { status } = await searchParams;
  const filter = ["active", "expired", "dismissed"].includes(status ?? "") ? (status as "active" | "expired" | "dismissed") : undefined;
  const repo = getRepository();
  const canEdit = ctx.brand.role !== "sales";

  const [{ items, total }, companies] = await Promise.all([
    repo.listSignals(ctx.brand.id, { status: filter, limit: 200 }),
    repo.listBrandCompanies(ctx.brand.id, { limit: 1000, sort: "name", dir: "asc" }),
  ]);

  async function statusAction(signalId: string, next: string) {
    "use server";
    const fd = new FormData();
    fd.set("signalId", signalId);
    fd.set("status", next);
    await setSignalStatusAction(fd);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 shadow-sm">
            <Activity className="h-5 w-5 text-amber-400" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Buying Signals</h1>
            <p className="text-sm text-muted-foreground">
              <span className="font-medium tabular-nums">{total}</span> signal{total === 1 ? "" : "s"} in <span className="font-medium">{ctx.brand.name}</span>
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 text-sm">
        {[undefined, "active", "expired", "dismissed"].map((s) => {
          const icon = s === "active" ? <CheckCircle2 className="h-3 w-3" /> : s === "expired" ? <Clock className="h-3 w-3" /> : s === "dismissed" ? <XCircle className="h-3 w-3" /> : <Activity className="h-3 w-3" />;
          return (
            <Link key={s ?? "all"} href={s ? `/signals?status=${s}` : "/signals"}>
              <Badge variant={(filter ?? undefined) === s ? "default" : "outline"} className="gap-1.5">
                {icon} {s ?? "all"}
              </Badge>
            </Link>
          );
        })}
      </div>

      {canEdit && (
        <Card>
          <CardHeader>
            <CardTitle>Record a signal</CardTitle>
            <CardDescription>Requires a source URL. Duplicate (company + source + category) submissions are ignored.</CardDescription>
          </CardHeader>
          <CardContent>
            <SignalForm companies={companies.items.map((c) => ({ id: c.id, name: c.displayName }))} />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="border-b px-5 py-3">
          <CardTitle className="text-sm font-semibold">Signals ({total})</CardTitle>
          <CardDescription>Sourced, dated commercial signals</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <Activity className="mb-2 h-8 w-8 text-muted-foreground/30" />
              <p className="text-sm font-medium text-muted-foreground">No signals recorded{filter ? ` with status "${filter}"` : ""}.</p>
            </div>
          ) : (
            <div className="overflow-x-auto p-2">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="pl-3">Detected</th>
                    <th>Company</th>
                    <th>Category</th>
                    <th>Description</th>
                    <th>Published</th>
                    <th>Source</th>
                    <th>Status</th>
                    {canEdit && <th className="pr-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {items.map((s) => {
                    const statusIcon =
                      s.status === "active" ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                      ) : s.status === "expired" ? (
                        <Clock className="h-3.5 w-3.5 text-amber-500" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 text-muted-foreground" />
                      );
                    return (
                      <tr key={s.id} className="align-top">
                        <td className="whitespace-nowrap pl-3 text-xs text-muted-foreground tabular-nums">{formatDate(s.detectedAt)}</td>
                        <td>
                          <Link href={`/companies/${s.companyId}`} className="text-[13px] text-primary hover:underline">
                            {s.companyName ?? "—"}
                          </Link>
                        </td>
                        <td>
                          <Badge variant="outline" className="text-[11px]">
                            {CATEGORY_LABELS[s.category] ?? s.category}
                          </Badge>
                        </td>
                        <td className="max-w-72 pr-3">
                          <div className="text-[13px]">{s.description}</div>
                          {s.recommendedAction && (
                            <div className="mt-0.5 text-[11px] text-muted-foreground">Next: {s.recommendedAction}</div>
                          )}
                        </td>
                        <td className="whitespace-nowrap text-xs tabular-nums">{s.publishedAt ? formatDate(s.publishedAt) : "—"}</td>
                        <td className="pr-3">
                          {s.sourceUrl ? (
                            <a href={s.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12px] text-primary hover:underline">
                              source <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : "—"}
                        </td>
                        <td>
                          <span className="inline-flex items-center gap-1.5">
                            {statusIcon}
                            <Badge variant={s.status === "active" ? "success" : s.status === "expired" ? "warning" : "secondary"} className="text-[11px]">
                              {s.status}
                            </Badge>
                          </span>
                        </td>
                        {canEdit && (
                          <td className="whitespace-nowrap pr-3 text-right">
                            {s.status === "active" ? (
                              <form action={statusAction.bind(null, s.id, "dismissed")}>
                                <Button size="sm" variant="ghost" className="h-7 text-[11px] px-2">
                                  <XCircle className="mr-1 h-3 w-3" /> Dismiss
                                </Button>
                              </form>
                            ) : (
                              <form action={statusAction.bind(null, s.id, "active")}>
                                <Button size="sm" variant="ghost" className="h-7 text-[11px] px-2">
                                  <CheckCircle2 className="mr-1 h-3 w-3" /> Reactivate
                                </Button>
                              </form>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
