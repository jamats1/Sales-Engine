import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { BudgetForm, EnrichmentRunForm, ProviderRowForm } from "./settings-forms";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

const fmtPct = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);
const fmtMoney = (cents: number | null) => (cents == null ? "—" : `$${(cents / 100).toFixed(2)}`);

export default async function ProvidersSettingsPage() {
  const ctx = await requireAppContext();
  const repo = getRepository();
  const isPlatformAdmin = ctx.brands.some((b) => b.role === "admin");
  const isEditor = ctx.brand.role === "admin" || ctx.brand.role === "researcher";

  const [settings, budget, performance, attempts, monthlySpend, dailyCalls] = await Promise.all([
    repo.listProviderSettings(),
    repo.getBudgetSettings(),
    repo.getProviderPerformance(ctx.brand.id),
    repo.listProviderAttempts(ctx.brand.id, { limit: 15 }),
    repo.getMonthlySpendCents(),
    repo.getDailyCalls(),
  ]);

  const perfByProvider = new Map(performance.map((p) => [p.provider, p]));

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Providers &amp; Budget</h1>
        <p className="text-sm text-muted-foreground">
          Free mode is the permanent foundation: the platform works with no paid keys.
          Paid providers are optional upgrades and only run when enabled, configured and inside budget.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Budget</CardTitle>
            <CardDescription>
              Default monthly paid spend is $0. When the budget is exhausted the router falls back to free providers automatically.
              Current month spend: <span className="font-medium">{fmtMoney(monthlySpend)}</span> · calls today: <span className="font-medium">{dailyCalls}</span>
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isPlatformAdmin ? <BudgetForm budget={budget} /> : (
              <p className="text-sm text-muted-foreground">
                Free-only: {budget.freeOnly ? "on" : "off"} · Monthly budget: {fmtMoney(budget.monthlyBudgetCents)} ·
                Daily paid-call limit: {budget.dailyCallLimit ?? "—"} (read-only: platform admins manage this)
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Contact enrichment — {ctx.brand.name}</CardTitle>
            <CardDescription>
              Runs the router over companies with a website. New contacts enter the approval queue as pending;
              pattern-generated emails are marked generated and are never verified automatically.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isEditor ? <EnrichmentRunForm /> : (
              <p className="text-sm text-muted-foreground">Only admins and researchers can run enrichment.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Providers</CardTitle>
          <CardDescription>Priority: lower runs first. Stats are measured for the active brand ({ctx.brand.name}).</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {settings.map((p) => {
            const perf = perfByProvider.get(p.provider);
            return (
              <div key={p.provider} className="space-y-1.5 border-b pb-3 last:border-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{p.label}</span>
                  <Badge variant={p.costTier === "free" ? "success" : "secondary"}>{p.costTier}</Badge>
                  <Badge variant="outline">{p.kind}</Badge>
                  {!p.enabled && <Badge variant="destructive">disabled</Badge>}
                  <span className="text-xs text-muted-foreground">
                    {fmtMoney(p.costPerCallCents)}/call
                    {perf ? ` · ${perf.attempts} attempts · success ${fmtPct(perf.successRate)} · ${perf.contactsDiscovered} contacts · approval ${fmtPct(perf.approvalRate)} · cost/approved ${fmtMoney(perf.costPerApprovedContactCents)}` : " · no usage yet"}
                  </span>
                </div>
                {p.notes && <p className="text-xs text-muted-foreground">{p.notes}</p>}
                {isPlatformAdmin ? <ProviderRowForm p={p} /> : (
                  <p className="text-xs text-muted-foreground">
                    {p.enabled ? "enabled" : "disabled"} · daily cap {p.dailyCallLimit ?? "—"} · monthly cap {fmtMoney(p.monthlyLimitCents)} · priority {p.priority}
                  </p>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent provider activity — {ctx.brand.name}</CardTitle>
        </CardHeader>
        <CardContent>
          {attempts.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">No provider attempts recorded for this brand yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="py-1.5 pr-3">When</th><th className="pr-2">Provider</th><th className="pr-2">Operation</th>
                  <th className="pr-2">Status</th><th className="pr-2">Results</th><th className="pr-2">Cost</th><th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {attempts.items.map((a) => (
                  <tr key={a.id} className="border-b last:border-0">
                    <td className="py-1.5 pr-2 whitespace-nowrap text-xs">{formatDate(a.createdAt)}</td>
                    <td className="pr-2">{a.provider}</td>
                    <td className="pr-2 text-xs">{a.operation}</td>
                    <td className="pr-2">
                      <Badge variant={a.status === "success" ? "success" : a.status === "failed" ? "destructive" : "secondary"}>
                        {a.status}
                      </Badge>
                    </td>
                    <td className="pr-2">{a.results}</td>
                    <td className="pr-2">{fmtMoney(a.costCents)}</td>
                    <td className="text-xs text-muted-foreground">{a.error ?? ""}</td>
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
