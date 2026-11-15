import Link from "next/link";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { setTenderRelevanceStatusAction } from "@/server/actions";
import { assessOpportunity } from "@/server/tenders/qualify";
import { brandCountries } from "@/server/tenders/router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/utils";
import { TenderDiscoveryForm, GdeltMonitorForm } from "./run-forms";
import { CheckCircle2, XCircle } from "lucide-react";

export const dynamic = "force-dynamic";

const DAY = 86400000;

interface SearchParams {
  country?: string;
  category?: string;
  publishedAfter?: string;
  closingBefore?: string;
  relevance?: string;
  queue?: string;
}

export default async function ProcurementPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requireAppContext();
  const sp = await searchParams;
  const repo = getRepository();
  const canEdit = ctx.brand.role !== "sales";
  const now = Date.now();
  const in14d = new Date(now + 14 * DAY).toISOString();
  const nowIso = new Date(now).toISOString();

  const relevance = ["low", "medium", "high"].includes(sp.relevance ?? "")
    ? (sp.relevance as "low" | "medium" | "high") : undefined;
  const queueFilter = ["new", "reviewed", "accepted", "dismissed"].includes(sp.queue ?? "")
    ? (sp.queue as "new" | "reviewed" | "accepted" | "dismissed") : undefined;

  const baseQuery = {
    brandId: ctx.brand.id,
    countryCode: sp.country || undefined,
    category: sp.category || undefined,
    publishedAfter: sp.publishedAfter || undefined,
    closingBefore: sp.closingBefore || undefined,
    minRelevance: relevance,
    relevanceStatus: queueFilter,
  };

  const [
    filtered,
    allRelevant,
    closingSoon,
    newSignals,
    performance,
    attempts,
  ] = await Promise.all([
    repo.listTenders({ ...baseQuery, limit: 200 }),
    repo.listTenders({ brandId: ctx.brand.id, limit: 500 }),
    repo.listTenders({ brandId: ctx.brand.id, closingAfter: nowIso, closingBefore: in14d, limit: 50 }),
    repo.listSignals(ctx.brand.id, { status: "active", limit: 10 }),
    repo.getProviderPerformance(ctx.brand.id),
    repo.listProviderAttempts(ctx.brand.id, { limit: 100 }),
  ]);

  // Aggregations over the relevant set.
  const relevantOnly = allRelevant.items.filter((t) => t.relevance?.relevance);
  const byCountry = new Map<string, number>();
  const byCategory = new Map<string, number>();
  const byIssuer = new Map<string, number>();
  let withContacts = 0;
  for (const t of relevantOnly) {
    if (t.countryCode) byCountry.set(t.countryCode, (byCountry.get(t.countryCode) ?? 0) + 1);
    for (const c of t.relevance?.matchedCategories ?? []) byCategory.set(c, (byCategory.get(c) ?? 0) + 1);
    byIssuer.set(t.procuringEntity, (byIssuer.get(t.procuringEntity) ?? 0) + 1);
    if (t.contactEmail || t.contactPhone || t.contactName) withContacts += 1;
  }
  const topIssuers = [...byIssuer.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const reviewQueue = allRelevant.items.filter((t) => t.relevance?.status === "new" && t.relevance.relevance);
  const tenderProviders = performance.filter((p) => ["etenders_za", "tenders_ke", "gdelt"].includes(p.provider));

  async function reviewAction(relevanceId: string, next: string) {
    "use server";
    const fd = new FormData();
    fd.set("relevanceId", relevanceId);
    fd.set("status", next);
    await setTenderRelevanceStatusAction(fd);
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Procurement Intelligence — {ctx.brand.name}</h1>
        <p className="text-sm text-muted-foreground">
          Real public tenders and buying signals. Every opportunity links to its original public
          evidence; unknown fields stay empty rather than guessed.
        </p>
      </div>

      {canEdit && (
        <Card>
          <CardHeader>
            <CardTitle>Run free discovery</CardTitle>
            <CardDescription>
              eTenders SA + PPIP Kenya (free public endpoints) and GDELT news signals. No paid calls.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <TenderDiscoveryForm />
            <GdeltMonitorForm />
          </CardContent>
        </Card>
      )}

      {/* Stats row */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Relevant tenders" value={relevantOnly.length} />
        <StatCard label="Closing ≤ 14 days" value={closingSoon.total} highlight={closingSoon.total > 0} />
        <StatCard label="In review queue" value={reviewQueue.length} />
        <StatCard label="With published contacts" value={withContacts} />
        <StatCard label="Active signals" value={newSignals.total} />
        <StatCard label="Countries" value={byCountry.size} />
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        {/* By country */}
        <Card>
          <CardHeader><CardTitle>Opportunities by country</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            {[...byCountry.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => (
              <div key={c} className="flex justify-between">
                <Link href={`/procurement?country=${c}`} className="text-primary hover:underline">{c}</Link>
                <span className="font-medium">{n}</span>
              </div>
            ))}
            {byCountry.size === 0 && <p className="text-muted-foreground">No relevant tenders yet.</p>}
          </CardContent>
        </Card>
        {/* By category */}
        <Card>
          <CardHeader><CardTitle>Opportunities by category</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            {[...byCategory.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([c, n]) => (
              <div key={c} className="flex justify-between">
                <span className="capitalize">{c}</span>
                <span className="font-medium">{n}</span>
              </div>
            ))}
            {byCategory.size === 0 && <p className="text-muted-foreground">No category matches yet.</p>}
          </CardContent>
        </Card>
        {/* High-priority issuers + source reliability */}
        <Card>
          <CardHeader><CardTitle>High-priority organizations</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            {topIssuers.map(([name, n]) => (
              <div key={name} className="flex justify-between gap-2">
                <span className="truncate">{name}</span>
                <Badge variant="outline">{n}</Badge>
              </div>
            ))}
            {topIssuers.length === 0 && <p className="text-muted-foreground">None yet.</p>}
            <div className="mt-3 border-t pt-2 text-xs text-muted-foreground">
              <div className="mb-1 font-medium text-foreground">Source reliability</div>
              {tenderProviders.map((p) => (
                <div key={p.provider} className="flex justify-between">
                  <span>{p.provider}</span>
                  <span>{p.attempts} runs · {p.successes} ok · ${(p.costCents / 100).toFixed(2)}</span>
                </div>
              ))}
              {tenderProviders.length === 0 && <div>No provider runs yet.</div>}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <form method="GET" className="flex flex-wrap items-end gap-2 text-sm">
        <label className="text-xs text-muted-foreground">Country
          <input name="country" defaultValue={sp.country ?? ""} placeholder="ZA" className="ml-1 h-8 w-16 rounded-md border px-2" />
        </label>
        <label className="text-xs text-muted-foreground">Category
          <input name="category" defaultValue={sp.category ?? ""} placeholder="cement" className="ml-1 h-8 w-32 rounded-md border px-2" />
        </label>
        <label className="text-xs text-muted-foreground">Published after
          <input name="publishedAfter" type="date" defaultValue={sp.publishedAfter ?? ""} className="ml-1 h-8 rounded-md border px-2" />
        </label>
        <label className="text-xs text-muted-foreground">Closing before
          <input name="closingBefore" type="date" defaultValue={sp.closingBefore ?? ""} className="ml-1 h-8 rounded-md border px-2" />
        </label>
        <label className="text-xs text-muted-foreground">Relevance
          <select name="relevance" defaultValue={sp.relevance ?? ""} className="ml-1 h-8 rounded-md border px-2">
            <option value="">any</option><option value="high">high</option>
            <option value="medium">medium+</option><option value="low">low+</option>
          </select>
        </label>
        <label className="text-xs text-muted-foreground">Queue
          <select name="queue" defaultValue={sp.queue ?? ""} className="ml-1 h-8 rounded-md border px-2">
            <option value="">any</option><option value="new">new</option>
            <option value="reviewed">reviewed</option><option value="accepted">accepted</option>
            <option value="dismissed">dismissed</option>
          </select>
        </label>
        <Button type="submit" size="sm" variant="secondary">Filter</Button>
      </form>

      {/* Tenders table */}
      <Card>
        <CardHeader>
          <CardTitle>Tenders ({filtered.total})</CardTitle>
          <CardDescription>Ordered by closing date. Qualification: product fit · active purchasing · deadline · buyer · geography · access · value.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {filtered.items.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">
              No tenders match. Run tender discovery above to pull the public portals.
            </p>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th className="pl-3">Closing</th>
                  <th>Tender</th>
                  <th>Issuer</th>
                  <th>Fit</th>
                  <th>Qualification</th>
                  <th>Contact</th>
                  <th>Evidence</th>
                  <th>Queue</th>
                  {canEdit && <th className="pr-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {filtered.items.map((t) => {
                  const assessment = assessOpportunity(t, t.relevance, {
                    brandCountries: brandCountries(ctx.brand),
                  });
                  return (
                    <tr key={t.id}>
                      <td className="whitespace-nowrap pl-3 text-xs">
                        {t.closingAt ? formatDate(t.closingAt) : "—"}
                        {t.closingAt && new Date(t.closingAt).getTime() - now < 14 * DAY && new Date(t.closingAt).getTime() > now && (
                          <Badge variant="warning" className="ml-1">soon</Badge>
                        )}
                      </td>
                      <td className="max-w-72">
                        <div className="font-medium">{t.title}</div>
                        <div className="text-xs text-muted-foreground">
                          {t.tenderRef ?? t.portalTenderId} · {t.portal}{t.category ? ` · ${t.category}` : ""}
                        </div>
                      </td>
                      <td className="max-w-44 text-xs">
                        {t.companyId && t.companyName ? (
                          <Link href={`/companies/${t.companyId}`} className="text-primary hover:underline">{t.companyName}</Link>
                        ) : t.procuringEntity}
                        <div className="text-muted-foreground">{t.countryCode ?? "—"}{t.province ? ` · ${t.province}` : ""}</div>
                      </td>
                      <td>
                        {t.relevance?.relevance ? (
                          <Badge variant={t.relevance.relevance === "high" ? "success" : t.relevance.relevance === "medium" ? "default" : "secondary"}>
                            {t.relevance.relevance}
                          </Badge>
                        ) : <span className="text-xs text-muted-foreground">none</span>}
                        {t.relevance?.matchedCategories[0] && (
                          <div className="mt-0.5 text-xs capitalize text-muted-foreground">{t.relevance.matchedCategories[0]}</div>
                        )}
                      </td>
                      <td className="text-xs text-muted-foreground">
                        {assessment.knownDimensions}/7 known
                        <div className="mt-0.5 flex gap-1">
                          {(["productRelevance", "activePurchasing", "deadline"] as const).map((d) => (
                            <span key={d} title={d} className={`inline-block h-2 w-2 rounded-full ${dotColor(assessment[d])}`} />
                          ))}
                        </div>
                      </td>
                      <td className="max-w-40 text-xs">
                        {t.contactName && <div>{t.contactName}</div>}
                        {t.contactEmail && <div className="truncate text-muted-foreground">{t.contactEmail}</div>}
                        {!t.contactName && !t.contactEmail && <span className="text-muted-foreground">—</span>}
                      </td>
                      <td className="text-xs">
                        {t.tenderUrl ? (
                          <a href={t.tenderUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">tender ↗</a>
                        ) : (
                          <span className="text-muted-foreground" title="No per-tender public URL; record came from the portal listing API">portal API</span>
                        )}
                      </td>
                      <td>
                        <Badge variant={t.relevance?.status === "new" ? "warning" : "outline"}>
                          {t.relevance?.status ?? "—"}
                        </Badge>
                      </td>
                      {canEdit && (
                        <td className="whitespace-nowrap pr-3 text-right">
                          {t.relevance && (
                            <div className="flex items-center justify-end gap-1">
                              <form action={reviewAction.bind(null, t.relevance.id, "accepted")}>
                                <Button size="sm" variant="outline" className="h-7 text-[11px] px-2">
                                  <CheckCircle2 className="mr-1 h-3 w-3 text-emerald-500" /> Accept
                                </Button>
                              </form>
                              <form action={reviewAction.bind(null, t.relevance.id, "dismissed")}>
                                <Button size="sm" variant="ghost" className="h-7 text-[11px] px-2">
                                  <XCircle className="mr-1 h-3 w-3" /> Dismiss
                                </Button>
                              </form>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      {/* New buying signals */}
      <Card>
        <CardHeader>
          <CardTitle>New buying signals ({newSignals.total} active)</CardTitle>
          <CardDescription>Latest GDELT + tender signals. Full list on the Signals page.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          {newSignals.items.slice(0, 5).map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-3">
              <span className="truncate">{s.companyName}: {s.description}</span>
              {s.sourceUrl && (
                <a href={s.sourceUrl} target="_blank" rel="noreferrer" className="shrink-0 text-xs text-primary hover:underline">source ↗</a>
              )}
            </div>
          ))}
          {newSignals.items.length === 0 && <p className="text-muted-foreground">No signals yet — run the GDELT monitor.</p>}
        </CardContent>
      </Card>

      {/* Review queue */}
      <Card>
        <CardHeader>
          <CardTitle>Review queue ({reviewQueue.length})</CardTitle>
          <CardDescription>Relevant tenders awaiting a human decision. Nothing is auto-accepted.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {reviewQueue.slice(0, 10).map((t) => (
            <div key={t.id} className="flex items-center justify-between gap-3 border-b pb-2 last:border-0">
              <div className="min-w-0">
                <div className="truncate font-medium">{t.title}</div>
                <div className="text-xs text-muted-foreground">
                  {t.procuringEntity} · closes {t.closingAt ? formatDate(t.closingAt) : "—"} · {t.relevance?.explanation}
                </div>
              </div>
              {canEdit && t.relevance && (
                <div className="flex shrink-0 items-center gap-1">
                  <form action={reviewAction.bind(null, t.relevance.id, "accepted")}>
                    <Button size="sm" variant="outline" className="h-7 text-[11px] px-2">
                      <CheckCircle2 className="mr-1 h-3 w-3 text-emerald-500" /> Accept
                    </Button>
                  </form>
                  <form action={reviewAction.bind(null, t.relevance.id, "dismissed")}>
                    <Button size="sm" variant="ghost" className="h-7 text-[11px] px-2">
                      <XCircle className="mr-1 h-3 w-3" /> Dismiss
                    </Button>
                  </form>
                </div>
              )}
            </div>
          ))}
          {reviewQueue.length === 0 && <p className="text-muted-foreground">Queue is empty.</p>}
        </CardContent>
      </Card>

      <div className="text-xs text-muted-foreground">
        Recent provider attempts: {attempts.total} recorded · Free mode enforced by provider settings.
      </div>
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

function dotColor(v: "low" | "medium" | "high" | null): string {
  if (v === "high") return "bg-green-500";
  if (v === "medium") return "bg-amber-400";
  if (v === "low") return "bg-slate-300";
  return "bg-slate-200";
}
