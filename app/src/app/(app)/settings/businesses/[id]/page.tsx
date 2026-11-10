import { notFound } from "next/navigation";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { BusinessProfileForm } from "./profile-form";

export const dynamic = "force-dynamic";

export default async function BusinessDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAppContext();
  if (ctx.brand.role !== "admin") {
    return (
      <p className="text-sm text-muted-foreground">Administrator role required.</p>
    );
  }
  const { id } = await params;
  const repo = getRepository();
  const brand = await repo.getBrand(id);
  if (!brand) notFound();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">{brand.name}</h1>
        <p className="text-sm text-muted-foreground">
          {brand.slug} · {brand.domain ?? "no domain"} · scoring and intelligence are independent per business
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Business profile</CardTitle>
          <CardDescription>
            Describes the business for research and qualification. Scoring inputs (target
            configuration and weights) remain under Settings → Scoring for this workspace.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <BusinessProfileForm brand={brand} />
        </CardContent>
      </Card>
    </div>
  );
}
