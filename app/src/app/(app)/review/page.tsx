import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { CompaniesTable } from "../companies/companies-table";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function ReviewPage() {
  const ctx = await requireAppContext();
  const repo = getRepository();
  const [needsReview, fresh] = await Promise.all([
    repo.listBrandCompanies(ctx.brand.id, { status: "needs_review", sort: "confidence", dir: "desc", limit: 200 }),
    repo.listBrandCompanies(ctx.brand.id, { status: "new", sort: "updated", dir: "desc", limit: 200 }),
  ]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Review Queue — {ctx.brand.name}</h1>
        <p className="text-sm text-muted-foreground">
          Human approval is required before a company counts as accepted. Flagged records (unreachable site,
          conflicting data, low confidence) land here automatically.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Needs review ({needsReview.total})</CardTitle>
          <CardDescription>Flagged by the pipeline — inspect evidence, then approve or reject</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {needsReview.items.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">Queue is empty. Nothing is waiting for review.</p>
          ) : (
            <CompaniesTable items={needsReview.items} />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>New, unreviewed ({fresh.total})</CardTitle>
          <CardDescription>Passed pipeline checks; awaiting human triage</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {fresh.items.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">No new records.</p>
          ) : (
            <CompaniesTable items={fresh.items} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
