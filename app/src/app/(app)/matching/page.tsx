import Link from "next/link";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { setSupplierMatchStatusAction } from "@/server/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

interface SearchParams { status?: string }

export default async function MatchingPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requireAppContext();
  const sp = await searchParams;
  const repo = getRepository();
  const canEdit = ctx.brand.role !== "sales";
  const statusFilter = ["new", "reviewed", "dismissed", "accepted"].includes(sp.status ?? "")
    ? (sp.status as "new" | "reviewed" | "dismissed" | "accepted") : undefined;

  const [matches, capabilities, companies, requirements] = await Promise.all([
    repo.listSupplierMatches(ctx.brand.id, { status: statusFilter, limit: 200 }),
    repo.listManufacturerCapabilities({ limit: 200 }),
    repo.listBrandCompanies(ctx.brand.id, { limit: 1000 }),
    repo.listProductRequirements({ limit: 500 }),
  ]);
  const companyName = new Map(companies.items.map((c) => [c.id, c.displayName]));
  const reqDesc = new Map(requirements.map((r) => [r.id, r.description]));

  const all = await repo.listSupplierMatches(ctx.brand.id, { limit: 500 });
  const byStatus = new Map<string, number>();
  for (const m of all.items) byStatus.set(m.status, (byStatus.get(m.status) ?? 0) + 1);

  async function review(matchId: string, status: string) {
    "use server";
    const fd = new FormData();
    fd.set("matchId", matchId);
    fd.set("status", status);
    await setSupplierMatchStatusAction(fd);
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Supplier Matching — {ctx.brand.name}</h1>
        <p className="text-sm text-muted-foreground">
          Evidenced manufacturer capabilities matched against product requirements. Scores are
          deterministic and explainable; unevidenced factors stay neutral rather than guessed.
          Accept or dismiss — every decision is human.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatCard label="Manufacturer capabilities" value={capabilities.length} />
        <StatCard label="New matches" value={byStatus.get("new") ?? 0} highlight={(byStatus.get("new") ?? 0) > 0} />
        <StatCard label="Reviewed" value={byStatus.get("reviewed") ?? 0} />
        <StatCard label="Accepted" value={byStatus.get("accepted") ?? 0} />
        <StatCard label="Dismissed" value={byStatus.get("dismissed") ?? 0} />
      </div>

      <form method="GET" className="flex items-end gap-2 text-sm">
        <label className="text-xs text-muted-foreground">Status
          <select name="status" defaultValue={sp.status ?? ""} className="ml-1 h-8 rounded-md border px-2">
            <option value="">any</option>
            <option value="new">new</option><option value="reviewed">reviewed</option>
            <option value="accepted">accepted</option><option value="dismissed">dismissed</option>
          </select>
        </label>
        <Button type="submit" size="sm" variant="secondary">Filter</Button>
      </form>

      <Card>
        <CardHeader>
          <CardTitle>Matches ({matches.total})</CardTitle>
          <CardDescription>
            Six weighted factors: certifications, capacity, MOQ, lead time, shipping, price.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {matches.items.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">
              No matches yet. Seed manufacturer capabilities (manual or CSV) and generate matches
              against product requirements.
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="py-2 pl-6 font-medium">Manufacturer</th>
                  <th className="font-medium">Requirement</th>
                  <th className="font-medium">Score</th>
                  <th className="font-medium">Price</th>
                  <th className="font-medium">Notes</th>
                  <th className="font-medium">Status</th>
                  {canEdit && <th className="pr-6 font-medium">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {matches.items.map((m) => (
                  <tr key={m.id} className="border-b align-top last:border-0">
                    <td className="max-w-44 py-2 pl-6">
                      <Link href={`/companies/${m.manufacturerCompanyId}`} className="font-medium text-primary hover:underline">
                        {companyName.get(m.manufacturerCompanyId) ?? "manufacturer"}
                      </Link>
                    </td>
                    <td className="max-w-52 pr-3 text-xs text-muted-foreground">
                      {reqDesc.get(m.requirementId) ?? "requirement"}
                    </td>
                    <td className="pr-3">
                      {m.matchScore !== null ? (
                        <Badge variant={m.matchScore >= 70 ? "success" : m.matchScore >= 45 ? "default" : "secondary"}>
                          {m.matchScore.toFixed(0)}
                        </Badge>
                      ) : <span className="text-xs text-muted-foreground">—</span>}
                    </td>
                    <td className="pr-3 text-xs">
                      {m.pricePosition && m.pricePosition !== "unknown"
                        ? m.pricePosition.replaceAll("_", " ")
                        : <span className="text-muted-foreground">unknown</span>}
                    </td>
                    <td className="max-w-56 pr-3 text-xs text-muted-foreground">
                      {m.qualityNotes && <div>{m.qualityNotes}</div>}
                      {m.complianceNotes && <div className="text-amber-600">{m.complianceNotes}</div>}
                      {m.deliveryNotes && <div>{m.deliveryNotes}</div>}
                    </td>
                    <td className="pr-3">
                      <Badge variant={m.status === "accepted" ? "success" : m.status === "dismissed" ? "destructive" : m.status === "new" ? "warning" : "outline"}>
                        {m.status}
                      </Badge>
                    </td>
                    {canEdit && (
                      <td className="whitespace-nowrap pr-6">
                        <div className="flex gap-1">
                          {m.status !== "accepted" && (
                            <form action={review.bind(null, m.id, "accepted")}>
                              <Button size="sm" variant="ghost">Accept</Button>
                            </form>
                          )}
                          {m.status !== "dismissed" && (
                            <form action={review.bind(null, m.id, "dismissed")}>
                              <Button size="sm" variant="ghost">Dismiss</Button>
                            </form>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Manufacturer capabilities ({capabilities.length})</CardTitle>
          <CardDescription>Shared, evidence-bound registry — every row names its source.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {capabilities.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">No capabilities seeded yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="py-2 pl-6 font-medium">Company</th>
                  <th className="font-medium">Category</th>
                  <th className="font-medium">Certifications</th>
                  <th className="font-medium">MOQ</th>
                  <th className="font-medium">Lead time</th>
                  <th className="font-medium">Exports</th>
                </tr>
              </thead>
              <tbody>
                {capabilities.map((c) => (
                  <tr key={c.id} className="border-b last:border-0">
                    <td className="py-2 pl-6">
                      <Link href={`/companies/${c.companyId}`} className="text-primary hover:underline">
                        {companyName.get(c.companyId) ?? "company"}
                      </Link>
                    </td>
                    <td className="pr-3 text-xs">{c.categorySlug}</td>
                    <td className="pr-3 text-xs">{c.attributes.certifications?.join(", ") || "—"}</td>
                    <td className="pr-3 text-xs">{c.attributes.moq ?? "—"}{c.attributes.moqUnit ? ` ${c.attributes.moqUnit}` : ""}</td>
                    <td className="pr-3 text-xs">{c.attributes.leadTimeDays != null ? `${c.attributes.leadTimeDays}d` : "—"}</td>
                    <td className="text-xs">{c.attributes.exportCountries?.join(", ") || "—"}</td>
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
