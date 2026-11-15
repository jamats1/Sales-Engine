import { notFound } from "next/navigation";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { BusinessProfileForm } from "./profile-form";

export const dynamic = "force-dynamic";

export default async function BusinessDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAppContext();
  const { id } = await params;
  // Must check the viewer's membership in THIS business (id), not their role
  // in whichever business happens to be active in their session - otherwise
  // an admin of one business could open (and the matching action fix means
  // only "open," not "edit") any other business's settings page just by
  // typing its id into the URL. A non-member gets the same 404 as a
  // nonexistent id, so this page never confirms which ids are real
  // businesses to someone outside them.
  const membership = ctx.brands.find((b) => b.id === id);
  if (!membership) notFound();
  if (membership.role !== "admin") {
    return (
      <p className="text-sm text-muted-foreground">Administrator role required.</p>
    );
  }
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
