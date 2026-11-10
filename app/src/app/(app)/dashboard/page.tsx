import Link from "next/link";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { countryName } from "@/lib/countries";
import { formatDate } from "@/lib/utils";
import { DailyTargets } from "./daily-targets";
import { ArrowRight, Radar, Building2, ClipboardCheck, DatabaseZap } from "lucide-react";

export const dynamic = "force-dynamic";

const CONTACT_STATUS_VARIANT: Record<string, "success" | "warning" | "destructive" | "muted"> = {
  approved: "success",
  pending: "warning",
  rejected: "destructive",
};

export default async function DashboardPage() {
  const ctx = await requireAppContext();
  const repo = getRepository();
  const [stats, contacts] = await Promise.all([
    repo.getDashboardStats(ctx.brand.id),
    repo.listContacts(ctx.brand.id, { limit: 6 }),
  ]);

  const firstName = ctx.user.name?.split(" ")[0] ?? ctx.user.email.split("@")[0];
  const today = new Date().toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const groups: { title: string; icon: typeof Radar; tint: string; metrics: { label: string; value: number; hint: string }[] }[] = [
    {
      title: "Prospecting", icon: Building2, tint: "text-sky-400",
      metrics: [
        { label: "Discovered", value: stats.totalCompanies, hint: "companies linked to this business" },
        { label: "New", value: stats.byStatus.new, hint: "awaiting triage" },
      ],
    },
    {
      title: "Review & approval", icon: ClipboardCheck, tint: "text-emerald-400",
      metrics: [
        { label: "Needs review", value: stats.byStatus.needs_review, hint: "flagged for a human decision" },
        { label: "Approved", value: stats.byStatus.approved, hint: "qualified prospects" },
      ],
    },
    {
      title: "Discovery jobs", icon: DatabaseZap, tint: "text-violet-400",
      metrics: [
        { label: "In progress", value: stats.jobs.queued + stats.jobs.running, hint: `of ${stats.jobs.total} total` },
        { label: "Duplicates caught", value: stats.duplicates, hint: `${stats.jobs.failed} failed` },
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
        <Link
          href="/discovery"
          className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
        >
          <Radar className="h-4 w-4" /> New discovery job
        </Link>
      </div>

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
              {g.metrics.map((m, i) => (
                <div key={m.label} className={i === 1 ? "px-5 py-4" : "border-l-0 px-5 py-4"}>
                  <div className="kpi-label">{m.label}</div>
                  <div className="kpi-value mt-1.5">{m.value}</div>
                  <div className="mt-1.5 text-xs text-muted-foreground">{m.hint}</div>
                </div>
              ))}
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
              <p className="p-5 text-sm text-muted-foreground">
                Nothing here yet — create your first discovery job to start researching companies.
              </p>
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
                    {stats.recentJobs.map((j) => (
                      <tr key={j.id}>
                        <td className="pl-3">{formatDate(j.createdAt)}</td>
                        <td className="capitalize">{j.filters.provider.replace("_", " ")}</td>
                        <td>
                          <Badge
                            variant={
                              j.status === "failed" ? "destructive" : j.status === "succeeded" ? "success" : "secondary"
                            }
                          >
                            {j.status}
                          </Badge>
                        </td>
                        <td className="text-right">{j.foundCount}</td>
                        <td className="text-right">{j.acceptedCount}</td>
                        <td className="text-right pr-3">{j.needsReviewCount}</td>
                      </tr>
                    ))}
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
          <CardContent className="max-h-72 overflow-y-auto p-2 scrollbar-thin">
            {stats.byCountry.length === 0 && (
              <p className="p-3 text-sm text-muted-foreground">No companies yet. Import a CSV or run a discovery job.</p>
            )}
            <table className="data-table">
              <tbody>
                {stats.byCountry.map((c) => (
                  <tr key={c.country}>
                    <td className="pl-3">{countryName(c.country)}</td>
                    <td className="pr-3 text-right font-medium">{c.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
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
              <p className="p-5 text-sm text-muted-foreground">No contacts yet — they appear here once discovery and enrichment find people.</p>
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
                    {contacts.items.map((c) => (
                      <tr key={c.id}>
                        <td className="pl-3 font-medium">{c.fullName}</td>
                        <td className="text-muted-foreground">{c.email ?? "—"}</td>
                        <td className="text-muted-foreground">{c.companyName ?? "—"}</td>
                        <td className="pr-3">
                          <Badge variant={CONTACT_STATUS_VARIANT[c.reviewStatus] ?? "muted"}>{c.reviewStatus}</Badge>
                        </td>
                      </tr>
                    ))}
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
            <div className="space-y-1.5">
              {stats.byProvider.length === 0 && <p className="text-muted-foreground">No sources recorded yet.</p>}
              {stats.byProvider.map((p) => (
                <div key={p.provider} className="flex justify-between">
                  <span className="capitalize text-muted-foreground">{p.provider.replace("_", " ")}</span>
                  <span className="font-medium">{p.count}</span>
                </div>
              ))}
            </div>
            <div className="space-y-1.5 border-t pt-3">
              {stats.providerUsage.length === 0 ? (
                <p className="text-muted-foreground">No paid provider calls recorded.</p>
              ) : (
                stats.providerUsage.map((p) => (
                  <div key={p.provider} className="flex justify-between">
                    <span className="capitalize text-muted-foreground">{p.provider} calls</span>
                    <span className="font-medium">{p.calls}</span>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
