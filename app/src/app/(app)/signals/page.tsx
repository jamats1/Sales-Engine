import Link from "next/link";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { setSignalStatusAction } from "@/server/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/utils";
import { SignalForm } from "./signal-form";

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
      <div>
        <h1 className="text-xl font-semibold">Buying Signals — {ctx.brand.name}</h1>
        <p className="text-sm text-muted-foreground">
          Sourced, dated commercial signals. Industry membership alone is never a signal;
          every record links to its original source.
        </p>
      </div>

      <div className="flex gap-2 text-sm">
        {[undefined, "active", "expired", "dismissed"].map((s) => (
          <Link key={s ?? "all"} href={s ? `/signals?status=${s}` : "/signals"}>
            <Badge variant={(filter ?? undefined) === s ? "default" : "outline"}>{s ?? "all"}</Badge>
          </Link>
        ))}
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
        <CardHeader>
          <CardTitle>Signals ({total})</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {items.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">No signals recorded{filter ? ` with status "${filter}"` : ""}.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="py-2 pl-6 font-medium">Detected</th>
                  <th className="font-medium">Company</th>
                  <th className="font-medium">Category</th>
                  <th className="font-medium">Description</th>
                  <th className="font-medium">Published</th>
                  <th className="font-medium">Source</th>
                  <th className="font-medium">Status</th>
                  {canEdit && <th className="pr-6 font-medium">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {items.map((s) => (
                  <tr key={s.id} className="border-b align-top last:border-0">
                    <td className="whitespace-nowrap py-2 pl-6 text-xs">{formatDate(s.detectedAt)}</td>
                    <td className="pr-3">
                      <Link href={`/companies/${s.companyId}`} className="text-primary hover:underline">
                        {s.companyName ?? "—"}
                      </Link>
                    </td>
                    <td className="pr-3"><Badge variant="outline">{CATEGORY_LABELS[s.category] ?? s.category}</Badge></td>
                    <td className="max-w-80 pr-3">
                      <div>{s.description}</div>
                      {s.recommendedAction && (
                        <div className="text-xs text-muted-foreground">Next: {s.recommendedAction}</div>
                      )}
                    </td>
                    <td className="whitespace-nowrap pr-3 text-xs">{s.publishedAt ? formatDate(s.publishedAt) : "—"}</td>
                    <td className="pr-3 text-xs">
                      {s.sourceUrl ? (
                        <a href={s.sourceUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">source ↗</a>
                      ) : "—"}
                    </td>
                    <td className="pr-3">
                      <Badge variant={s.status === "active" ? "success" : s.status === "expired" ? "warning" : "secondary"}>
                        {s.status}
                      </Badge>
                    </td>
                    {canEdit && (
                      <td className="whitespace-nowrap pr-6">
                        {s.status === "active" && (
                          <div className="flex gap-1">
                            <form action={statusAction.bind(null, s.id, "dismissed")}>
                              <Button size="sm" variant="ghost">Dismiss</Button>
                            </form>
                          </div>
                        )}
                        {s.status !== "active" && (
                          <form action={statusAction.bind(null, s.id, "active")}>
                            <Button size="sm" variant="ghost">Reactivate</Button>
                          </form>
                        )}
                      </td>
                    )}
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
