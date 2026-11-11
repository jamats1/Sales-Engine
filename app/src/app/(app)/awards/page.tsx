import Link from "next/link";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/utils";
import { Trophy, FileText, CheckCircle2, Clock } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function AwardsPage() {
  const ctx = await requireAppContext();
  const repo = getRepository();

  const [awards, lots, tasks, companies] = await Promise.all([
    repo.listContractAwards({ limit: 100 }),
    repo.listAwardLots({ limit: 500 }),
    repo.listResearchTasks({ limit: 100 }),
    repo.listBrandCompanies(ctx.brand.id, { limit: 1000 }),
  ]);
  const companyName = new Map(companies.items.map((c) => [c.id, c.displayName]));
  const lotsByAward = new Map<string, typeof lots>();
  for (const l of lots) {
    const arr = lotsByAward.get(l.awardId) ?? [];
    arr.push(l);
    lotsByAward.set(l.awardId, arr);
  }
  const taskByLot = new Map(tasks.map((t) => [t.awardLotId, t]));
  const resolved = lots.filter((l) => l.winnerCompanyId).length;
  const pendingTasks = tasks.filter((t) => t.status === "pending").length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 shadow-sm">
            <Trophy className="h-5 w-5 text-amber-400" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Award Intelligence</h1>
            <p className="text-sm text-muted-foreground">
              <span className="font-medium tabular-nums">{awards.length}</span> award{awards.length === 1 ? "" : "s"} in <span className="font-medium">{ctx.brand.name}</span>
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Award notices" value={awards.length} />
        <StatCard label="Awarded lots" value={lots.length} />
        <StatCard label="Resolved winners" value={resolved} />
        <StatCard label="Research tasks pending" value={pendingTasks} highlight={pendingTasks > 0} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Contract awards ({awards.length})</CardTitle>
          <CardDescription>
            Multi-lot and multi-winner notices; every lot names its evidence source.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {awards.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No awards ingested yet. Award notices enter via portal adapters or manual ingestion
              with a traceable source.
            </p>
          )}
          {awards.map((a) => {
            const awardLots = lotsByAward.get(a.id) ?? [];
            return (
              <div key={a.id} className="rounded-md border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium">{a.title}</div>
                    <div className="text-xs text-muted-foreground">
                      {a.institution} · {a.portal} · {a.countryCode ?? "—"} · published {a.publishedAt ? formatDate(a.publishedAt) : "—"}
                    </div>
                  </div>
                  {a.totalValue !== null && (
                    <Badge variant="outline" title="Published contract value — the winner's contract with the institution, never our revenue">
                      contract {a.currency ?? ""} {a.totalValue.toLocaleString()}
                    </Badge>
                  )}
                </div>
                {awardLots.length > 0 && (
                  <table className="mt-2 w-full text-sm">
                    <thead>
                      <tr className="border-b text-left text-xs text-muted-foreground">
                        <th className="py-1 font-medium">Lot</th>
                        <th className="font-medium">Winner (as published)</th>
                        <th className="font-medium">Resolved company</th>
                        <th className="font-medium">Lot value</th>
                        <th className="font-medium">Research</th>
                      </tr>
                    </thead>
                    <tbody>
                      {awardLots.map((l) => {
                        const task = taskByLot.get(l.id);
                        return (
                          <tr key={l.id} className="border-b last:border-0">
                            <td className="py-1 pr-3 text-xs">{l.lotNumber ?? "—"}{l.title ? ` · ${l.title}` : ""}</td>
                            <td className="pr-3 text-xs">{l.winnerNameRaw ?? <span className="text-muted-foreground">not published</span>}</td>
                            <td className="pr-3 text-xs">
                              {l.winnerCompanyId ? (
                                <Link href={`/companies/${l.winnerCompanyId}`} className="text-primary hover:underline">
                                  {companyName.get(l.winnerCompanyId) ?? "company"}
                                </Link>
                              ) : (
                                <Badge variant="warning">unresolved</Badge>
                              )}
                            </td>
                            <td className="pr-3 text-xs">
                              {l.lotValue !== null ? `${l.currency ?? ""} ${l.lotValue.toLocaleString()}` : "—"}
                            </td>
                            <td className="text-xs">
                              {task ? (
                                <Badge variant={task.status === "done" ? "success" : task.status === "failed" ? "destructive" : "secondary"}>
                                  {task.status}
                                </Badge>
                              ) : <span className="text-muted-foreground">—</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            );
          })}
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
