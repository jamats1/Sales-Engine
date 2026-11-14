import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CatalogLinksPanel } from "./catalogs-client";

export const dynamic = "force-dynamic";

export default async function CatalogLinksPage() {
  const ctx = await requireAppContext();
  const isAdmin = ctx.brand.role === "admin";
  const links = await getRepository().listCatalogLinks(ctx.brand.id);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Catalog Links — {ctx.brand.name}</h1>
        <p className="text-sm text-muted-foreground">
          Different catalogs for different kinds of buyers. Add one here, then use{" "}
          <code className="rounded bg-muted px-1 py-0.5 text-xs">{"{{catalog_url}}"}</code> in a campaign
          message — each recipient gets the catalog matching their own industry, or your default if none match.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Your catalogs</CardTitle>
          <CardDescription>
            The industry tag is matched loosely against each contact&apos;s own industry — it doesn&apos;t need
            to be an exact word-for-word match. Mark one as default for contacts with no match.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CatalogLinksPanel initialLinks={links} isAdmin={isAdmin} />
        </CardContent>
      </Card>
    </div>
  );
}
