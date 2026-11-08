import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function SourcesPage() {
  const ctx = await requireAppContext();
  const repo = getRepository();
  const { items, total } = await repo.listBrandSources(ctx.brand.id, 200, 0);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Sources — {ctx.brand.name}</h1>
        <p className="text-sm text-muted-foreground">
          Provenance for every collected record: provider, URL, access timestamp, usage basis.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Recorded sources</CardTitle>
          <CardDescription>{total} source record(s) linked to this brand&apos;s companies</CardDescription>
        </CardHeader>
        <CardContent>
          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">No sources recorded yet. Run a discovery job or import a CSV first.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="py-2 font-medium">Accessed</th>
                  <th className="font-medium">Provider</th>
                  <th className="font-medium">Type</th>
                  <th className="font-medium">Title / URL</th>
                  <th className="font-medium">Example company</th>
                  <th className="font-medium">Usage basis</th>
                </tr>
              </thead>
              <tbody>
                {items.map((s) => (
                  <tr key={s.id} className="border-b align-top last:border-0">
                    <td className="whitespace-nowrap py-2 pr-3 text-xs">{formatDate(s.accessedAt)}</td>
                    <td className="pr-3"><Badge variant="outline">{s.provider}</Badge></td>
                    <td className="pr-3 text-xs">{s.sourceType}</td>
                    <td className="max-w-96 pr-3">
                      {s.sourceUrl ? (
                        <a href={s.sourceUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                          {s.title ?? s.sourceUrl}
                        </a>
                      ) : (
                        <span>{s.title ?? "—"}</span>
                      )}
                    </td>
                    <td className="pr-3 text-xs text-muted-foreground">{s.companyName ?? "—"}</td>
                    <td className="text-xs text-muted-foreground">{s.usageRights ?? "—"}</td>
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
