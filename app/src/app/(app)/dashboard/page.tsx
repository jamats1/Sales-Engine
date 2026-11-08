import Link from "next/link";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { countryName } from "@/lib/countries";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const ctx = await requireAppContext();
  const repo = getRepository();
  const stats = await repo.getDashboardStats(ctx.brand.id);

  const statusCards: { label: string; value: number; hint: string }[] = [
    { label: "Companies", value: stats.totalCompanies, hint: "linked to this brand" },
    { label: "Approved", value: stats.byStatus.approved, hint: "human-approved" },
    { label: "Needs review", value: stats.byStatus.needs_review, hint: "flagged by pipeline" },
    { label: "New", value: stats.byStatus.new, hint: "awaiting triage" },
    { label: "Rejected", value: stats.byStatus.rejected, hint: "human-rejected" },
    { label: "Duplicates caught", value: stats.duplicates, hint: "across all jobs" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-xl font-semibold">Dashboard — {ctx.brand.name}</h1>
          <p className="text-sm text-muted-foreground">{ctx.brand.targetConfig.positioning}</p>
        </div>
        <Button variant="outline" size="sm">
          <Link href="/discovery">New discovery job</Link>
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        {statusCards.map((c) => (
          <Card key={c.label}>
            <CardHeader className="p-4 pb-1">
              <CardDescription>{c.label}</CardDescription>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              <div className="text-2xl font-semibold">{c.value}</div>
              <div className="text-xs text-muted-foreground">{c.hint}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Jobs</CardTitle>
            <CardDescription>Discovery job outcomes</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {(["queued", "running", "succeeded", "failed"] as const).map((s) => (
              <div key={s} className="flex justify-between">
                <span className="capitalize text-muted-foreground">{s}</span>
                <Badge variant={s === "failed" ? "destructive" : s === "succeeded" ? "success" : "secondary"}>
                  {stats.jobs[s]}
                </Badge>
              </div>
            ))}
            <div className="flex justify-between border-t pt-2 font-medium">
              <span>Total</span>
              <span>{stats.jobs.total}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Geography</CardTitle>
            <CardDescription>Companies by country</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {stats.byCountry.length === 0 && (
              <p className="text-muted-foreground">No companies yet. Import a CSV or run a discovery job.</p>
            )}
            {stats.byCountry.map((c) => (
              <div key={c.country} className="flex justify-between">
                <span className="text-muted-foreground">{countryName(c.country)}</span>
                <span className="font-medium">{c.count}</span>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Source coverage & usage</CardTitle>
            <CardDescription>Where records came from; provider API calls</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="space-y-1">
              {stats.byProvider.length === 0 && <p className="text-muted-foreground">No sources recorded yet.</p>}
              {stats.byProvider.map((p) => (
                <div key={p.provider} className="flex justify-between">
                  <span className="text-muted-foreground">{p.provider}</span>
                  <span className="font-medium">{p.count} companies</span>
                </div>
              ))}
            </div>
            <div className="border-t pt-2 space-y-1">
              {stats.providerUsage.length === 0 ? (
                <p className="text-muted-foreground">No paid provider calls recorded.</p>
              ) : (
                stats.providerUsage.map((p) => (
                  <div key={p.provider} className="flex justify-between">
                    <span className="text-muted-foreground">{p.provider} calls</span>
                    <span className="font-medium">{p.calls}</span>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent jobs</CardTitle>
        </CardHeader>
        <CardContent>
          {stats.recentJobs.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nothing here yet — this is an honest empty state. Create your first discovery job to start researching companies.
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2 font-medium">Created</th>
                  <th className="font-medium">Provider</th>
                  <th className="font-medium">Status</th>
                  <th className="font-medium">Found</th>
                  <th className="font-medium">Accepted</th>
                  <th className="font-medium">Duplicates</th>
                  <th className="font-medium">Needs review</th>
                </tr>
              </thead>
              <tbody>
                {stats.recentJobs.map((j) => (
                  <tr key={j.id} className="border-b last:border-0">
                    <td className="py-2">{formatDate(j.createdAt)}</td>
                    <td>{j.filters.provider}</td>
                    <td>
                      <Badge variant={j.status === "failed" ? "destructive" : j.status === "succeeded" ? "success" : "secondary"}>
                        {j.status}
                      </Badge>
                    </td>
                    <td>{j.foundCount}</td>
                    <td>{j.acceptedCount}</td>
                    <td>{j.duplicateCount}</td>
                    <td>{j.needsReviewCount}</td>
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
