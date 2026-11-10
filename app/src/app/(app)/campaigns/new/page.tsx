import { requireAppContext } from "@/server/guard";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CreateCampaignForm } from "../campaign-client";

export const dynamic = "force-dynamic";

export default async function NewCampaignPage() {
  await requireAppContext();
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">New campaign</h1>
        <p className="text-sm text-muted-foreground">Step 1 of 2 — campaign information. Prospects, sequence and sending setup come next.</p>
      </div>
      <Card>
        <CardHeader className="border-b px-5 py-3">
          <CardTitle className="text-sm font-semibold">Campaign information</CardTitle>
          <CardDescription>Who this campaign targets and what it promotes</CardDescription>
        </CardHeader>
        <CardContent className="p-5">
          <CreateCampaignForm />
        </CardContent>
      </Card>
    </div>
  );
}
