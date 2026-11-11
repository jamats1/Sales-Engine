import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/utils";
import { Globe2, ExternalLink } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function SourcesPage() {
  const ctx = await requireAppContext();
  const repo = getRepository();
  const { items, total } = await repo.listBrandSources(ctx.brand.id, 200, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/15 shadow-sm">
            <Globe2 className="h-5 w-5 text-cyan-400" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Sources</h1>
            <p className="text-sm text-muted-foreground">
              <span className="font-medium tabular-nums">{total}</span> source{total === 1 ? "" : "s"} in <span className="font-medium">{ctx.brand.name}</span>
            </p>
          </div>
        </div>
      </div>
      <Card>
        <CardHeader className="border-b px-5 py-3">
          <CardTitle className="text-sm font-semibold">Recorded sources</CardTitle>
          <CardDescription>Provenance for every collected record</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <Globe2 className="mb-2 h-8 w-8 text-muted-foreground/30" />
              <p className="text-sm font-medium text-muted-foreground">No sources recorded yet.</p>
              <p className="mt-1 text-xs text-muted-foreground/70">Run a discovery job or import a CSV first.</p>
            </div>
          ) : (
            <div className="overflow-x-auto p-2">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="pl-3">Accessed</th>
                    <th>Provider</th>
                    <th>Type</th>
                    <th>Title / URL</th>
                    <th>Example company</th>
                    <th className="pr-3">Usage basis</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((s) => (
                    <tr key={s.id}>
                      <td className="whitespace-nowrap pl-3 text-xs text-muted-foreground tabular-nums">{formatDate(s.accessedAt)}</td>
                      <td><Badge variant="outline" className="text-[11px] capitalize">{s.provider}</Badge></td>
                      <td className="text-[12px]">{s.sourceType}</td>
                      <td className="max-w-80 pr-3">
                        {s.sourceUrl ? (
                          <a href={s.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12px] text-primary hover:underline">
                            {s.title ?? s.sourceUrl} <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          <span className="text-[12px]">{s.title ?? "—"}</span>
                        )}
                      </td>
                      <td className="text-xs text-muted-foreground">{s.companyName ?? "—"}</td>
                      <td className="text-xs text-muted-foreground pr-3">{s.usageRights ?? "—"}</td>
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
