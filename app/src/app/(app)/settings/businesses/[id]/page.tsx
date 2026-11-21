import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { setBusinessActiveAction } from "@/server/business-actions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusinessProfileForm } from "./profile-form";
import { AnalyzeBusinessPanel } from "./analyze-panel";

export const dynamic = "force-dynamic";

export default async function BusinessDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAppContext();
  const { id } = await params;
  const repo = getRepository();
  // Must check the viewer's membership in THIS business (id) directly via
  // getUserMembership, NOT ctx.brands - ctx.brands (requireAppContext ->
  // getUserBrands) only ever returns ACTIVE brands (by design, so the brand
  // switcher never offers a paused one), so a paused business's own admin
  // would otherwise be 404'd out of the one page that can resume it. This
  // still can't be fooled by typing another business's id: a non-member
  // (active or not) gets the same 404 as a nonexistent id.
  const role = await repo.getUserMembership(ctx.user.id, id);
  if (!role) notFound();
  if (role !== "admin") {
    return (
      <p className="text-sm text-muted-foreground">Administrator role required.</p>
    );
  }
  const brand = await repo.getBrand(id);
  if (!brand) notFound();

  async function toggleActive() {
    "use server";
    await setBusinessActiveAction(id, !brand!.active);
  }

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
          <CardTitle>1. Business profile</CardTitle>
          <CardDescription>
            Describes the business for research and qualification. Scoring inputs (target
            configuration and weights) remain under Settings → Scoring for this workspace.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <BusinessProfileForm brand={brand} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Analyze with AI</CardTitle>
          <CardDescription>
            Reads the business&apos;s own website once and suggests a profile and ICP segments to
            review. Never fabricates — if the site can&apos;t be reached or no AI provider is
            configured, you can still fill everything in manually above.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AnalyzeBusinessPanel brand={brand} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>3. Sender &amp; mailbox</CardTitle>
          <CardDescription>Reuses the existing mailbox system — no separate setup here.</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Once activated, switch your workspace to this business and add a sending mailbox under{" "}
            <Link href="/mailboxes" className="text-primary underline-offset-2 hover:underline">
              Mailboxes &amp; Domains
            </Link>
            .
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>4. Activate</CardTitle>
          <CardDescription>Pausing never deletes campaigns, conversations, or opportunities.</CardDescription>
        </CardHeader>
        <CardContent className="flex items-center gap-3">
          <Badge variant={brand.active ? "secondary" : "warning"}>{brand.active ? "active" : "inactive"}</Badge>
          <form action={toggleActive}>
            <Button type="submit" variant="outline">
              {brand.active ? "Pause business" : "Resume business"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
