import Link from "next/link";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CreateBusinessForm } from "./create-form";

export const dynamic = "force-dynamic";

export default async function BusinessesPage() {
  const ctx = await requireAppContext();
  // repo.listBrands() returns EVERY business on the whole platform - this
  // page must only ever show the ones the viewer actually belongs to.
  // Previously showed every business to every signed-in user, with a
  // "Manage" link gated only on the viewer's role in their own currently-
  // active brand - so an admin of one business could open and edit a
  // completely unrelated one just by clicking the link this page itself
  // rendered for it. Each row's own real membership (ctx.brands) decides
  // both whether it appears at all and whether "Manage" shows.
  const brands = ctx.brands;
  const isAdmin = ctx.brand.role === "admin";

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Business Management</h1>
        <p className="text-sm text-muted-foreground">
          Each business has independent intelligence, scoring and workspaces. Companies are shared
          globally; fit scores are evaluated per business and never reused across businesses.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Businesses ({brands.length})</CardTitle>
          <CardDescription>
            Soley B2B and Huanda Shop remain as business entities — their records are unchanged.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-y">
            {brands.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <div className="font-medium">
                    {b.name}{" "}
                    <span className="text-xs text-muted-foreground">({b.slug})</span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {b.domain ?? "no domain"} · model: {b.businessProfile?.businessModel ?? "—"}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {!b.active && <Badge variant="warning">inactive</Badge>}
                  {isAdmin ? (
                    <Link
                      href={`/settings/businesses/${b.id}`}
                      className="text-sm text-primary underline-offset-2 hover:underline"
                    >
                      Manage
                    </Link>
                  ) : (
                    <Badge variant="secondary">{ctx.brands.find((x) => x.id === b.id)?.role ?? "no access"}</Badge>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      {isAdmin && (
        <Card>
          <CardHeader>
            <CardTitle>Create a new business</CardTitle>
            <CardDescription>
              No deployment or code change needed — the business is ready for its own prospecting
              strategy immediately.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CreateBusinessForm />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
