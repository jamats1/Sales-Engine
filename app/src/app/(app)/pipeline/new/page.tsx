import Link from "next/link";
import { Building2, FileText, Lock, Plus, Sparkles } from "lucide-react";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NewOpportunityForm } from "./new-opportunity-form";

export const dynamic = "force-dynamic";

export default async function NewOpportunityPage() {
  const ctx = await requireAppContext();
  const repo = getRepository();
  const companies = await repo.listBrandCompanies(ctx.brand.id, { limit: 1000 });
  const canEdit = ctx.brand.role !== "sales";
  const buyers = companies.items
    .map((c) => ({
      id: c.id,
      displayName: c.displayName,
      countryCode: c.countryCode,
      industry: c.industry,
    }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));

  return (
    <div className="space-y-5">
      <div>
        <Link href="/pipeline" className="text-sm text-primary hover:underline">
          ← Commercial pipeline
        </Link>
      </div>

      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 shadow-sm">
          <Plus className="h-5 w-5 text-emerald-400" />
        </span>
        <div>
          <h1 className="text-xl font-semibold tracking-tight">New opportunity</h1>
          <p className="text-sm text-muted-foreground">
            Add a manual commercial opportunity for a buyer in <span className="font-medium">{ctx.brand.name}</span>.
          </p>
        </div>
      </div>

      {!canEdit ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Lock className="h-4 w-4 text-muted-foreground" />
              Read-only role
            </CardTitle>
            <CardDescription>
              Your role can view the pipeline but cannot create or edit commercial opportunities.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/pipeline" className={buttonVariants({ variant: "outline", size: "sm" })}>
              Back to pipeline
            </Link>
          </CardContent>
        </Card>
      ) : buyers.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Building2 className="h-4 w-4 text-muted-foreground" />
              No buyer companies yet
            </CardTitle>
            <CardDescription>
              A manual opportunity links to a buyer company that already exists in{" "}
              <span className="font-medium">{ctx.brand.name}</span>. Add or import a company first, then come back here.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-2">
            <Link href="/companies" className={buttonVariants({ size: "sm" })}>
              Go to companies
            </Link>
            <Link href="/pipeline" className={buttonVariants({ variant: "outline", size: "sm" })}>
              Back to pipeline
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Opportunity details</CardTitle>
              <CardDescription>
                New opportunities start in the <span className="font-medium">Discovered</span> stage. Demand
                class records what evidence you have today — you can refine value, contacts and quotations in
                the workspace afterwards.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <NewOpportunityForm buyers={buyers} brandName={ctx.brand.name} />
            </CardContent>
          </Card>

          <div className="space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                  <Sparkles className="h-4 w-4 text-primary" />
                  What happens next
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <Step
                  n={1}
                  title="Starts as Discovered"
                  body="Nothing is auto-qualified. Stage, demand class and value stay human-controlled."
                />
                <Step
                  n={2}
                  title="Build the deal in the workspace"
                  body="Set the next action, estimated value, primary contact and move the stage as the deal progresses."
                />
                <Step
                  n={3}
                  title="Quote, then close"
                  body="Create quotation drafts from the workspace. Marking the opportunity won records an order value."
                />
              </CardContent>
            </Card>

            <Card>
              <CardContent className="flex items-start gap-2.5 p-4 text-xs leading-relaxed text-muted-foreground">
                <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground/70" />
                <p>
                  Creating an opportunity writes a commercial record only. It never sends email, so it works
                  normally while outbound sending is paused.
                </p>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

function Step({ n, title, body }: { n: number; title: string; body: string }) {
  return (
    <div className="flex gap-2.5">
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[11px] font-semibold text-primary">
        {n}
      </span>
      <div className="min-w-0">
        <div className="text-[13px] font-medium">{title}</div>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{body}</p>
      </div>
    </div>
  );
}
