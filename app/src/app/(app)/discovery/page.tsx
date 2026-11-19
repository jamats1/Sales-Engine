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
import { Radar, DatabaseZap, CheckCircle2, XCircle, Clock, AlertCircle } from "lucide-react";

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
  const segments = await repo.listIcpSegments(ctx.brand.id);
  const segmentName = new Map(segments.map((s) => [s.id, s.name]));
  const providers = getSearchProviders().map((p) => ({
    name: p.name,
    label: p.label,
    configured: p.isConfigured(),
    setupHint: p.setupHint(),
  }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 shadow-sm">
            <Radar className="h-5 w-5 text-sky-400" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Discovery Jobs</h1>
            <p className="text-sm text-muted-foreground">
              <span className="font-medium tabular-nums">{jobs.length}</span> job{jobs.length === 1 ? "" : "s"} in <span className="font-medium">{ctx.brand.name}</span>
            </p>
          </div>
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
            <JobForm providers={providers} segments={segments} canCreate={ctx.brand.role !== "sales"} />
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader className="border-b px-5 py-3">
            <CardTitle className="text-sm font-semibold">Job history</CardTitle>
            <CardDescription>{jobs.length} job(s) for this brand</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {jobs.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-center">
                <DatabaseZap className="mb-2 h-8 w-8 text-muted-foreground/30" />
                <p className="text-sm font-medium text-muted-foreground">No discovery jobs yet</p>
                <p className="mt-1 text-xs text-muted-foreground/70">Create a job or import a CSV to start researching companies.</p>
              </div>
            ) : (
              <div className="overflow-x-auto p-2">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th className="pl-3">Created</th>
                      <th>Provider</th>
                      <th>Filters</th>
                      <th>Target</th>
                      <th>Status</th>
                      <th className="text-right">Results</th>
                      <th className="pr-3"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {jobs.map((j) => {
                      const statusIcon =
                        j.status === "succeeded" ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                        ) : j.status === "failed" ? (
                          <XCircle className="h-3.5 w-3.5 text-destructive" />
                        ) : j.status === "running" ? (
                          <Clock className="h-3.5 w-3.5 text-amber-500" />
                        ) : j.status === "queued" ? (
                          <AlertCircle className="h-3.5 w-3.5 text-muted-foreground" />
                        ) : null;
                      return (
                        <tr key={j.id}>
                          <td className="whitespace-nowrap pl-3 text-xs text-muted-foreground tabular-nums">{formatDate(j.createdAt)}</td>
                          <td className="text-[13px] capitalize">{j.filters.provider.replace("_", " ")}</td>
                          <td className="max-w-56 pr-3 text-xs text-muted-foreground">
                            <div className="truncate">{j.filters.geography}{j.filters.niche ? ` · ${j.filters.niche}` : ""}</div>
                            {j.filters.csvFileName && <div className="truncate text-[11px]">file: {j.filters.csvFileName}</div>}
                            {j.filters.icpSegmentId && (
                              <div className="truncate text-[11px] text-sky-600 dark:text-sky-400">
                                segment: {segmentName.get(j.filters.icpSegmentId) ?? "deleted segment"}
                              </div>
                            )}
                          </td>
                          <td className="text-xs tabular-nums">{j.requestedCount}</td>
                          <td>
                            <span className="inline-flex items-center gap-1.5">
                              {statusIcon}
                              <Badge variant={JOB_VARIANT[j.status] ?? "secondary"} className="text-[11px]">
                                {j.status}
                              </Badge>
                            </span>
                            {j.attempts > 1 && <div className="mt-0.5 text-[10px] text-muted-foreground">attempt {j.attempts}</div>}
                            {j.error && <div className="mt-1 max-w-48 truncate text-[11px] text-destructive">{j.error}</div>}
                          </td>
                          <td className="text-right text-xs tabular-nums">
                            <span className="font-medium">{j.foundCount}</span>
                            {" / "}
                            <span className="text-muted-foreground">{j.duplicateCount}</span>
                            {" / "}
                            <span className="text-amber-600 dark:text-amber-400">{j.needsReviewCount}</span>
                            {" / "}
                            <span className="text-destructive">{j.rejectedCount}</span>
                          </td>
                          <td className="whitespace-nowrap pr-3">
                            {j.status === "failed" && (
                              <form action={retryJobAction}>
                                <input type="hidden" name="jobId" value={j.id} />
                                <Button size="sm" variant="outline" className="h-7 text-[11px]">Retry</Button>
                              </form>
                            )}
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
      </div>
    </div>
  );
}
