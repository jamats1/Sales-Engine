import Link from "next/link";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { countryName, countryFlag } from "@/lib/countries";
import { Avatar } from "@/components/avatar";
import { formatDate } from "@/lib/utils";
import { DailyTargets } from "./daily-targets";
import {
  CommercialPulse,
  RecentOpportunities,
  type DashboardOpportunity,
} from "./commercial-overview";
import {
  ArrowRight, Radar, Building2, Briefcase, ClipboardCheck, DatabaseZap, TrendingUp, Users,
  CheckCircle2, AlertCircle, Clock, Globe2, XCircle,
} from "lucide-react";

export const dynamic = "force-dynamic";

const CONTACT_STATUS_VARIANT: Record<string, "success" | "warning" | "destructive" | "muted"> = {
  approved: "success",
  pending: "warning",
  rejected: "destructive",
};

export default async function DashboardPage() {
  const ctx = await requireAppContext();
  const repo = getRepository();
  const [stats, contacts, opportunitiesPage, wonPage, lostPage, companiesPage, emailStats, orderTotals] = await Promise.all([
    repo.getDashboardStats(ctx.brand.id),
    repo.listContacts(ctx.brand.id, { limit: 6 }),
    repo.listOpportunities(ctx.brand.id, { limit: 500 }),
    repo.listOpportunities(ctx.brand.id, { stage: "won", limit: 1 }),
    repo.listOpportunities(ctx.brand.id, { stage: "lost", limit: 1 }),
    repo.listBrandCompanies(ctx.brand.id, { limit: 1000 }),
    repo.getEmailStats(ctx.brand.id),
    repo.sumOrderValueByBrand(ctx.brand.id),
  ]);
  const canEdit = ctx.brand.role !== "sales";
  const companyNames: Record<string, string> = {};
  for (const company of companiesPage.items) companyNames[company.id] = company.displayName;
  // The 500-row page supplies the newest rows; totals remain exact even beyond
  // that window. Every non-won/lost opportunity is open.
  const totalOpportunityCount = opportunitiesPage.total;
  const wonCount = wonPage.total;
  const lostCount = lostPage.total;
  const openOpportunityCount = Math.max(0, totalOpportunityCount - wonCount - lostCount);
  const recentOpportunities: DashboardOpportunity[] = [...opportunitiesPage.items]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 5)
    .map((o) => ({
      id: o.id,
      buyerCompanyId: o.buyerCompanyId,
      stage: o.stage,
      estimatedValue: o.estimatedValue,
      currency: o.currency,
      nextAction: o.nextAction,
      createdAt: o.createdAt,
    }));

  const firstName = ctx.user.name?.split(" ")[0] ?? ctx.user.email.split("@")[0];
  const today = new Date().toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const groups: { title: string; icon: typeof Radar; tint: string; metrics: { label: string; value: number; hint: string; icon?: typeof TrendingUp }[] }[] = [
    {
      title: "Prospecting", icon: Building2, tint: "text-sky-400",
      metrics: [
        { label: "Discovered", value: stats.totalCompanies, hint: "companies linked to this business", icon: Building2 },
        { label: "New", value: stats.byStatus.new, hint: "awaiting triage", icon: Clock },
      ],
    },
    {
      title: "Review & approval", icon: ClipboardCheck, tint: "text-emerald-400",
      metrics: [
        { label: "Needs review", value: stats.byStatus.needs_review, hint: "flagged for a human decision", icon: AlertCircle },
        { label: "Approved", value: stats.byStatus.approved, hint: "qualified prospects", icon: CheckCircle2 },
      ],
    },
    {
      title: "Discovery jobs", icon: DatabaseZap, tint: "text-violet-400",
      metrics: [
        { label: "In progress", value: stats.jobs.queued + stats.jobs.running, hint: `of ${stats.jobs.total} total`, icon: Radar },
        { label: "Duplicates caught", value: stats.duplicates, hint: `${stats.jobs.failed} failed`, icon: AlertCircle },
      ],
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Welcome back, {firstName}.</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Here&apos;s what&apos;s happening with {ctx.brand.name} today · {today}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <Link
              href="/pipeline/new"
              className={buttonVariants({ variant: "outline", className: "px-3" })}
            >
              <Briefcase className="h-4 w-4" /> New opportunity
            </Link>
          )}
          <Link
            href="/discovery"
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
          >
            <Radar className="h-4 w-4" /> New discovery job
          </Link>
        </div>
      </div>

      {/* Commercial pulse */}
      <CommercialPulse
        openCount={openOpportunityCount}
        wonCount={wonCount}
        lostCount={lostCount}
        totalCount={totalOpportunityCount}
        orderTotals={orderTotals}
        activeCampaigns={emailStats.activeCampaigns}
        totalCampaigns={emailStats.totalCampaigns}
        replies={emailStats.replies}
      />

      {/* Recent opportunities */}
      <RecentOpportunities
        opportunities={recentOpportunities}
        companyNames={companyNames}
        canEdit={canEdit}
        brandName={ctx.brand.name}
      />

      {/* KPI groups */}
      <div className="grid gap-4 md:grid-cols-3">
        {groups.map((g) => (
          <Card key={g.title} className="card-hover">
            <CardHeader className="border-b px-5 py-3">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <g.icon className={`h-4 w-4 ${g.tint}`} /> {g.title}
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 divide-x p-0">
              {g.metrics.map((m, i) => {
                const MetricIcon = m.icon;
                return (
                  <div key={m.label} className={i === 1 ? "px-5 py-4" : "border-l-0 px-5 py-4"}>
                    <div className="flex items-center gap-1.5">
                      {MetricIcon && <MetricIcon className="h-3.5 w-3.5 text-muted-foreground/60" />}
                      <div className="kpi-label">{m.label}</div>
                    </div>
                    <div className="kpi-value mt-1.5">{m.value.toLocaleString()}</div>
                    <div className="mt-1.5 text-[11px] text-muted-foreground">{m.hint}</div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Daily activity */}
      <Card>
        <CardHeader className="border-b px-5 py-3">
          <CardTitle className="text-sm font-semibold">Daily activity</CardTitle>
          <CardDescription>Your workload at a glance — adjust targets to match your plan</CardDescription>
        </CardHeader>
        <CardContent className="p-5">
          <DailyTargets
            actuals={{
              prospects: stats.byStatus.new,
              reviewed: stats.byStatus.approved + stats.byStatus.rejected,
              jobs: stats.jobs.succeeded,
            }}
          />
        </CardContent>
      </Card>

      <div className="grid gap-4 xl:grid-cols-3">
        {/* Recent jobs */}
        <Card className="xl:col-span-2">
          <CardHeader className="border-b px-5 py-3">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-sm font-semibold">Recent discovery jobs</CardTitle>
                <CardDescription>Latest prospecting runs for this business</CardDescription>
              </div>
              <Link href="/discovery" className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                View all <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {stats.recentJobs.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-center">
                <DatabaseZap className="mb-2 h-8 w-8 text-muted-foreground/30" />
                <p className="text-sm font-medium text-muted-foreground">No discovery jobs yet</p>
                <p className="mt-1 text-xs text-muted-foreground/70">Create your first job to start researching companies.</p>
                <Link
                  href="/discovery"
                  className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
                >
                  <Radar className="h-3.5 w-3.5" /> New discovery job
                </Link>
              </div>
            ) : (
              <div className="overflow-x-auto p-2">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th className="pl-3">Created</th>
                      <th>Provider</th>
                      <th>Status</th>
                      <th className="text-right">Found</th>
                      <th className="text-right">Accepted</th>
                      <th className="text-right pr-3">Needs review</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.recentJobs.map((j) => {
                      const providerLabel = j.filters.provider.replace("_", " ");
                      const providerInitials = j.filters.provider.slice(0, 2).toUpperCase();
                      const statusIcon =
                        j.status === "succeeded" ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                        ) : j.status === "failed" ? (
                          <XCircle className="h-3.5 w-3.5 text-destructive" />
                        ) : j.status === "running" ? (
                          <Clock className="h-3.5 w-3.5 text-amber-500" />
                        ) : null;
                      return (
                        <tr key={j.id}>
                          <td className="pl-3 text-xs text-muted-foreground tabular-nums">{formatDate(j.createdAt)}</td>
                          <td>
                            <span className="flex items-center gap-2">
                              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-secondary text-[10px] font-bold uppercase text-muted-foreground">
                                {providerInitials}
                              </span>
                              <span className="text-[13px] capitalize">{providerLabel}</span>
                            </span>
                          </td>
                          <td>
                            <span className="inline-flex items-center gap-1.5">
                              {statusIcon}
                              <Badge
                                variant={
                                  j.status === "failed" ? "destructive" : j.status === "succeeded" ? "success" : j.status === "running" ? "warning" : "secondary"
                                }
                              >
                                {j.status}
                              </Badge>
                            </span>
                          </td>
                          <td className="text-right font-medium tabular-nums">{j.foundCount}</td>
                          <td className="text-right text-emerald-500 tabular-nums">{j.acceptedCount}</td>
                          <td className="text-right pr-3 text-amber-500 tabular-nums">{j.needsReviewCount}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Geography */}
        <Card>
          <CardHeader className="border-b px-5 py-3">
            <CardTitle className="text-sm font-semibold">Geography</CardTitle>
            <CardDescription>Companies by country</CardDescription>
          </CardHeader>
          <CardContent className="max-h-72 overflow-y-auto p-5 scrollbar-thin">
            {stats.byCountry.length === 0 && (
              <p className="text-sm text-muted-foreground">No companies yet. Import a CSV or run a discovery job.</p>
            )}
            {(() => {
              const max = Math.max(1, ...stats.byCountry.map((c) => c.count));
              return (
                <ul className="space-y-2.5">
                  {stats.byCountry.map((c) => (
                    <li key={c.country} className="space-y-1">
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="flex items-center gap-1.5">
                          <span aria-hidden="true">{countryFlag(c.country) || "🏳"}</span>
                          <span className="font-medium">{countryName(c.country)}</span>
                        </span>
                        <span className="text-xs font-semibold text-muted-foreground">{c.count}</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
                        <div className="h-full rounded-full bg-primary/70" style={{ width: `${Math.round((c.count / max) * 100)}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              );
            })()}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        {/* Latest contacts */}
        <Card className="xl:col-span-2">
          <CardHeader className="border-b px-5 py-3">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-sm font-semibold">Latest enriched contacts</CardTitle>
                <CardDescription>Most recently added contacts in this workspace</CardDescription>
              </div>
              <Link href="/contacts" className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                View all <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {contacts.items.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-center">
                <Users className="mb-2 h-8 w-8 text-muted-foreground/30" />
                <p className="text-sm font-medium text-muted-foreground">No contacts yet</p>
                <p className="mt-1 text-xs text-muted-foreground/70">They appear here once discovery and enrichment find people.</p>
              </div>
            ) : (
              <div className="overflow-x-auto p-2">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th className="pl-3">Name</th>
                      <th>Email</th>
                      <th>Company</th>
                      <th className="pr-3">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {contacts.items.map((c) => {
                      const statusIcon =
                        c.reviewStatus === "approved" ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                        ) : c.reviewStatus === "rejected" ? (
                          <XCircle className="h-3.5 w-3.5 text-destructive" />
                        ) : (
                          <Clock className="h-3.5 w-3.5 text-amber-500" />
                        );
                      return (
                        <tr key={c.id}>
                          <td className="pl-3">
                            <span className="flex items-center gap-2.5">
                              <Avatar name={c.fullName} email={c.email} size="sm" />
                              <span className="font-medium text-[13px]">{c.fullName}</span>
                            </span>
                          </td>
                          <td className="text-xs text-muted-foreground">{c.email ?? "—"}</td>
                          <td className="text-xs text-muted-foreground">{c.companyName ?? "—"}</td>
                          <td className="pr-3">
                            <span className="inline-flex items-center gap-1.5">
                              {statusIcon}
                              <Badge variant={CONTACT_STATUS_VARIANT[c.reviewStatus] ?? "muted"}>{c.reviewStatus}</Badge>
                            </span>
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

        {/* Source coverage & usage */}
        <Card>
          <CardHeader className="border-b px-5 py-3">
            <CardTitle className="text-sm font-semibold">Sources & usage</CardTitle>
            <CardDescription>Where records came from; provider API calls</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 p-5 text-sm">
            {stats.byProvider.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-6 text-center">
                <Globe2 className="mb-2 h-6 w-6 text-muted-foreground/30" />
                <p className="text-xs text-muted-foreground">No sources recorded yet.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {stats.byProvider.map((p) => {
                  const maxCount = Math.max(1, ...stats.byProvider.map((x) => x.count));
                  const pct = Math.round((p.count / maxCount) * 100);
                  return (
                    <div key={p.provider} className="space-y-1">
                      <div className="flex items-center justify-between text-[12px]">
                        <span className="capitalize font-medium text-muted-foreground">{p.provider.replace("_", " ")}</span>
                        <span className="font-semibold tabular-nums">{p.count}</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
                        <div
                          className="h-full rounded-full bg-primary/60 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {stats.providerUsage.length > 0 && (
              <>
                <div className="border-t pt-3">
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground/60">API Usage</p>
                  <div className="space-y-2">
                    {stats.providerUsage.map((p) => (
                      <div key={p.provider} className="flex items-center justify-between text-[13px]">
                        <span className="capitalize text-muted-foreground">{p.provider} calls</span>
                        <span className="font-semibold tabular-nums">{p.calls}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
