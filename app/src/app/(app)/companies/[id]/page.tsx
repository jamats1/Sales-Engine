import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { setCompanyStatusAction, saveCompanyNotesAction } from "@/server/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { countryName } from "@/lib/countries";
import { formatDate } from "@/lib/utils";
import { CompanyEditForm } from "./edit-form";
import { NotesForm } from "./notes-form";
import { AccountProfileForm } from "./account-profile-form";
import { ProductMatches } from "./product-matches";

export const dynamic = "force-dynamic";

export default async function CompanyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAppContext();
  const { id } = await params;
  const repo = getRepository();
  const [detail, profile, latestQual, qualHistory, companyContacts, companySignals, productMatches] = await Promise.all([
    repo.getCompanyDetail(ctx.brand.id, id),
    repo.getAccountProfile(ctx.brand.id, id),
    repo.getLatestQualificationScore(ctx.brand.id, id),
    repo.listQualificationScores(ctx.brand.id, id, 10),
    repo.listContacts(ctx.brand.id, { companyId: id, limit: 50 }),
    repo.listSignals(ctx.brand.id, { companyId: id, limit: 50 }),
    repo.listCompanyProductMatches(ctx.brand.id, id),
  ]);
  if (!detail) notFound();
  const ex = detail.brand.scoreExplanation;
  const canEdit = ctx.brand.role !== "sales";

  async function statusAction(status: string) {
    "use server";
    const fd = new FormData();
    fd.set("status", status);
    fd.append("companyIds", id);
    await setCompanyStatusAction(fd);
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <Link href="/companies" className="text-sm text-primary hover:underline">← Companies</Link>
          <h1 className="mt-1 text-xl font-semibold">{detail.displayName}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {detail.website && (
              <a href={detail.website} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                {detail.normalizedDomain}
              </a>
            )}
            <span>{detail.countryCode ? `${detail.countryCode} · ${countryName(detail.countryCode)}` : "Country unknown"}</span>
            {detail.industry && <span>· {detail.industry}</span>}
          </div>
        </div>
        <div className="flex gap-2">
          <form action={statusAction.bind(null, "approved")}><Button size="sm">Approve</Button></form>
          <form action={statusAction.bind(null, "needs_review")}><Button size="sm" variant="outline">Needs review</Button></form>
          <form action={statusAction.bind(null, "rejected")}><Button size="sm" variant="destructive">Reject</Button></form>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle>Brand evaluation — {ctx.brand.name}</CardTitle>
            <CardDescription>
              Status: <Badge variant={detail.brand.status === "approved" ? "success" : detail.brand.status === "rejected" ? "destructive" : detail.brand.status === "needs_review" ? "warning" : "secondary"}>{detail.brand.status.replace("_", " ")}</Badge>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Fit score</span>
              <span className="text-lg font-semibold">{detail.brand.fitScore != null ? Math.round(detail.brand.fitScore) : "—"} / 100</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Confidence</span>
              <span className="font-medium">{detail.brand.confidence != null ? Math.round(detail.brand.confidence) : "—"} / 100</span>
            </div>
            {detail.brand.flags.length > 0 && (
              <div>
                <div className="mb-1 text-muted-foreground">Flags</div>
                <div className="flex flex-wrap gap-1">
                  {detail.brand.flags.map((f) => <Badge key={f} variant="warning">{f}</Badge>)}
                </div>
              </div>
            )}
            {ex && (
              <div className="border-t pt-3">
                <div className="mb-2 font-medium">Score explanation <span className="text-xs text-muted-foreground">({ex.scoringVersion}, {formatDate(ex.computedAt)})</span></div>
                <div className="space-y-2">
                  {ex.breakdown.map((b) => (
                    <div key={b.dimension}>
                      <div className="flex justify-between">
                        <span className="capitalize text-muted-foreground">{b.dimension}</span>
                        <span>{b.awarded} / {b.weight}</span>
                      </div>
                      <div className="text-xs text-muted-foreground">{b.reason}</div>
                      {b.matched.length > 0 && (
                        <div className="mt-0.5 flex flex-wrap gap-1">
                          {b.matched.map((m) => <Badge key={m} variant="outline" className="text-[10px]">{m}</Badge>)}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Identity & description</CardTitle>
            <CardDescription>Canonical record (shared across brands); brand evaluations are separate</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>{detail.description ?? <span className="text-muted-foreground">No description collected yet. Unknown stays unknown.</span>}</p>
            {detail.buyerType && <p><span className="text-muted-foreground">Buyer type:</span> {detail.buyerType}</p>}
            {detail.buyingSignal && <p><span className="text-muted-foreground">Buying signal:</span> {detail.buyingSignal}</p>}
            <div className="border-t pt-3">
              <div className="mb-2 font-medium">Edit record</div>
              <CompanyEditForm companyId={detail.id} initial={{
                displayName: detail.displayName, website: detail.website, countryCode: detail.countryCode,
                industry: detail.industry, description: detail.description,
                buyerType: detail.buyerType, buyingSignal: detail.buyingSignal,
              }} />
            </div>
            <div className="border-t pt-3">
              <div className="mb-2 font-medium">Researcher notes</div>
              <NotesForm companyId={detail.id} initialNotes={detail.brand.notes ?? ""} saveAction={saveCompanyNotesAction} />
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="flex items-center gap-3 pt-2">
        <h2 className="shrink-0 text-sm font-semibold text-muted-foreground">Research detail</h2>
        <div className="h-px flex-1 bg-border" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Account research profile</CardTitle>
          <CardDescription>
            Structured commercial intelligence. Empty fields mean unknown — they are never filled
            with guesses. Link a source URL so claims stay traceable.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AccountProfileForm companyId={id} initial={profile} canEdit={canEdit} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Qualification — six dimensions</CardTitle>
          <CardDescription>
            {latestQual
              ? `Latest: ${latestQual.model} (${latestQual.scoringVersion}), ${formatDate(latestQual.computedAt)} · ${qualHistory.length} record(s) in history. "—" = not yet assessed; the composite never includes missing dimensions.`
              : "No qualification recorded yet. Run a re-score from Settings or wait for the next discovery job."}
          </CardDescription>
        </CardHeader>
        {latestQual && (
          <CardContent className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {([
                ["ICP fit", latestQual.icpFit],
                ["Product relevance", latestQual.productRelevance],
                ["Buying intent", latestQual.buyingIntent],
                ["Contact quality", latestQual.contactQuality],
                ["Evidence confidence", latestQual.evidenceConfidence],
                ["Commercial potential", latestQual.commercialPotential],
              ] as const).map(([label, value]) => (
                <div key={label} className="rounded-md border p-2 text-center">
                  <div className="text-xs text-muted-foreground">{label}</div>
                  <div className="text-lg font-semibold">{value ?? "—"}</div>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between border-t pt-3">
              <span className="text-muted-foreground">Composite (gated fit-1.1.0 total)</span>
              <span className="text-lg font-semibold">{latestQual.composite ?? "—"} / 100</span>
            </div>
            {Array.isArray(latestQual.explanations?.missingDimensions) &&
              (latestQual.explanations.missingDimensions as string[]).length > 0 && (
              <p className="text-xs text-muted-foreground">
                Not yet assessed: {(latestQual.explanations.missingDimensions as string[]).join(", ")}
              </p>
            )}
          </CardContent>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Soley product-catalog matches</CardTitle>
          <CardDescription>
            Deterministic match against the 3 real Soley catalogs (Htlab, CMM, ALZX) — keyword overlap with this
            company&apos;s own recorded industry, description and evidence, never a guess from industry proximity alone.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ProductMatches matches={productMatches} />
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Contacts ({companyContacts.total})</CardTitle>
            <CardDescription>Decision-makers found for this account — approval queue on the Contacts page</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {companyContacts.items.length === 0 ? (
              <p className="text-muted-foreground">No contacts recorded for this company yet.</p>
            ) : (
              companyContacts.items.map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-2">
                  <div>
                    <span className="font-medium">{c.fullName}</span>
                    {c.role && <span className="text-muted-foreground"> · {c.role}</span>}
                  </div>
                  <div className="flex gap-1">
                    <Badge variant={c.emailStatus === "verified" ? "success" : "secondary"}>{c.emailStatus}</Badge>
                    <Badge variant={c.reviewStatus === "approved" ? "success" : c.reviewStatus === "rejected" ? "destructive" : "warning"}>
                      {c.reviewStatus}
                    </Badge>
                  </div>
                </div>
              ))
            )}
            <Link href="/contacts" className="block pt-1 text-xs text-primary hover:underline">Open contacts →</Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Signals ({companySignals.total})</CardTitle>
            <CardDescription>Sourced buying signals linked to this account</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {companySignals.items.length === 0 ? (
              <p className="text-muted-foreground">No signals recorded for this company yet.</p>
            ) : (
              companySignals.items.map((s) => (
                <div key={s.id} className="flex items-start justify-between gap-2">
                  <div>
                    <div>{s.description}</div>
                    <div className="text-xs text-muted-foreground">
                      {s.category.replace(/_/g, " ")} · detected {formatDate(s.detectedAt)}
                      {s.sourceUrl && (
                        <> · <a href={s.sourceUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">source ↗</a></>
                      )}
                    </div>
                  </div>
                  <Badge variant={s.status === "active" ? "success" : s.status === "expired" ? "warning" : "secondary"}>
                    {s.status}
                  </Badge>
                </div>
              ))
            )}
            <Link href="/signals" className="block pt-1 text-xs text-primary hover:underline">Open signals →</Link>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Evidence ({detail.evidence.length})</CardTitle>
          <CardDescription>Every assertion links to its source and capture timestamp</CardDescription>
        </CardHeader>
        <CardContent>
          {detail.evidence.length === 0 ? (
            <p className="text-sm text-muted-foreground">No evidence recorded.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="py-2 font-medium">Observed</th>
                  <th className="font-medium">Claim type</th>
                  <th className="font-medium">Claim</th>
                  <th className="font-medium">Excerpt</th>
                  <th className="font-medium">Source</th>
                  <th className="font-medium">Conf.</th>
                </tr>
              </thead>
              <tbody>
                {detail.evidence.map((e) => (
                  <tr key={e.id} className="border-b align-top last:border-0">
                    <td className="whitespace-nowrap py-2 pr-3 text-xs">{formatDate(e.observedAt)}</td>
                    <td className="pr-3"><Badge variant="outline">{e.claimType}</Badge></td>
                    <td className="max-w-64 pr-3">{e.claimText}</td>
                    <td className="max-w-72 pr-3 text-xs text-muted-foreground">{e.excerpt ? `“${e.excerpt.slice(0, 160)}${e.excerpt.length > 160 ? "…" : ""}”` : "—"}</td>
                    <td className="pr-3 text-xs">
                      {e.sourceUrl ? (
                        <a href={e.sourceUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                          {e.sourceProvider ?? "source"} ↗
                        </a>
                      ) : (
                        <span className="text-muted-foreground">{e.sourceProvider ?? "—"}</span>
                      )}
                    </td>
                    <td className="text-xs">{e.confidence != null ? Math.round(e.confidence) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Edit history</CardTitle>
        </CardHeader>
        <CardContent>
          {detail.history.length === 0 ? (
            <p className="text-sm text-muted-foreground">No recorded changes.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {detail.history.map((h) => (
                <li key={h.id} className="flex gap-2 text-muted-foreground">
                  <span className="whitespace-nowrap text-xs">{formatDate(h.createdAt)}</span>
                  <span className="font-medium text-foreground">{h.action}</span>
                  <span className="text-xs">{h.actorEmail ?? "system"}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
