import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import type { CompanyListQuery, CompanyStatus } from "@/server/db/types";
import { CompaniesTable } from "./companies-table";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import Link from "next/link";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;

export default async function CompaniesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const ctx = await requireAppContext();
  const sp = await searchParams;
  const query: CompanyListQuery = {
    q: sp.q || undefined,
    status: (sp.status as CompanyStatus | undefined) || undefined,
    country: sp.country || undefined,
    industry: sp.industry || undefined,
    sort: (sp.sort as CompanyListQuery["sort"]) || "updated",
    dir: sp.dir === "asc" ? "asc" : "desc",
    limit: PAGE_SIZE,
    offset: Math.max(0, (parseInt(sp.page ?? "1", 10) || 1) - 1) * PAGE_SIZE,
  };
  const repo = getRepository();
  const { items, total } = await repo.listBrandCompanies(ctx.brand.id, query);
  const page = Math.floor((query.offset ?? 0) / PAGE_SIZE) + 1;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  function pageUrl(p: number) {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (v && k !== "page") params.set(k, v);
    params.set("page", String(p));
    return `/companies?${params.toString()}`;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Companies — {ctx.brand.name}</h1>
          <p className="text-sm text-muted-foreground">
            {total} record{total === 1 ? "" : "s"} in this brand workspace
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm">
            <Link href={`/api/export/companies?${new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]).toString()}`}>
              Export CSV
            </Link>
          </Button>
          <Button variant="outline" size="sm">
            <Link href="/discovery">Import / discover</Link>
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {total === 0 ? (
            <div className="p-10 text-center text-sm text-muted-foreground">
              <p className="mb-2 font-medium text-foreground">No companies match.</p>
              <p>
                This workspace is empty (or your filters match nothing). Start a discovery job or import a CSV —
                records appear here only after the pipeline collects real evidence.
              </p>
            </div>
          ) : (
            <CompaniesTable items={items} />
          )}
        </CardContent>
      </Card>

      {pages > 1 && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">Page {page} of {pages}</span>
          <div className="flex gap-2">
            {page > 1 && <Button variant="outline" size="sm"><Link href={pageUrl(page - 1)}>Previous</Link></Button>}
            {page < pages && <Button variant="outline" size="sm"><Link href={pageUrl(page + 1)}>Next</Link></Button>}
          </div>
        </div>
      )}
    </div>
  );
}
