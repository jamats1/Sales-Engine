import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { getSearchProviders } from "@/server/discovery/registry";
import { retryJobAction } from "@/server/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { JobForm } from "./job-form";
import { RunNowButton } from "./run-now-button";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

const JOB_VARIANT: Record<string, "secondary" | "warning" | "success" | "destructive"> = {
  queued: "secondary",
  running: "warning",
  succeeded: "success",
  failed: "destructive",
  cancelled: "secondary",
};

export default async function DiscoveryPage() {
  const ctx = await requireAppContext();
  const repo = getRepository();
  const jobs = await repo.listJobs(ctx.brand.id, 50);
  const providers = getSearchProviders().map((p) => ({
    name: p.name,
    label: p.label,
    configured: p.isConfigured(),
    setupHint: p.setupHint(),
  }));

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Discovery Jobs — {ctx.brand.name}</h1>
          <p className="text-sm text-muted-foreground">
            Research real companies via a configured provider or CSV import. Nothing is fabricated: every record carries source evidence.
          </p>
        </div>
        <RunNowButton />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle>New discovery job</CardTitle>
            <CardDescription>Brand: {ctx.brand.name}. Geography uses ISO codes — never hard-coded.</CardDescription>
          </CardHeader>
          <CardContent>
            <JobForm providers={providers} canCreate={ctx.brand.role !== "sales"} />
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Job history</CardTitle>
            <CardDescription>{jobs.length} job(s) for this brand</CardDescription>
          </CardHeader>
          <CardContent>
            {jobs.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No jobs yet. Create one on the left — with no API keys configured, use the CSV import provider,
                which works fully offline.
              </p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="py-2 font-medium">Created</th>
                    <th className="font-medium">Provider</th>
                    <th className="font-medium">Filters</th>
                    <th className="font-medium">Target</th>
                    <th className="font-medium">Status</th>
                    <th className="font-medium">Results (found/dup/review/rej)</th>
                    <th className="font-medium"></th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.map((j) => (
                    <tr key={j.id} className="border-b align-top last:border-0">
                      <td className="whitespace-nowrap py-2 pr-2 text-xs">{formatDate(j.createdAt)}</td>
                      <td className="pr-2">{j.filters.provider}</td>
                      <td className="max-w-52 pr-2 text-xs text-muted-foreground">
                        {j.filters.geography}; {j.filters.niche || "—"}; {j.filters.buyerType || "—"}
                        {j.filters.csvFileName && <div>file: {j.filters.csvFileName}</div>}
                      </td>
                      <td className="pr-2">{j.requestedCount}</td>
                      <td className="pr-2">
                        <Badge variant={JOB_VARIANT[j.status] ?? "secondary"}>{j.status}</Badge>
                        {j.attempts > 1 && <div className="text-xs text-muted-foreground">attempt {j.attempts}</div>}
                        {j.error && <div className="mt-1 max-w-48 text-xs text-destructive">{j.error}</div>}
                      </td>
                      <td className="pr-2 text-xs">
                        {j.foundCount} / {j.duplicateCount} / {j.needsReviewCount} / {j.rejectedCount}
                      </td>
                      <td>
                        {j.status === "failed" && (
                          <form action={retryJobAction}>
                            <input type="hidden" name="jobId" value={j.id} />
                            <Button size="sm" variant="outline">Retry</Button>
                          </form>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
