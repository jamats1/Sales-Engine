import Link from "next/link";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CampaignStatusButtons } from "./campaign-client";
import { computeLifecyclePhase } from "@/server/email/lifecycle-label";
import { isOutboundSendingEnabled } from "@/server/email/outbound-mode";

export const dynamic = "force-dynamic";

const STATUS_VARIANT: Record<string, "success" | "warning" | "destructive" | "muted" | "default"> = {
  draft: "muted", pending_approval: "warning", scheduled: "default", active: "success",
  paused: "warning", completed: "default", cancelled: "muted", failed: "destructive",
};

export default async function CampaignsPage() {
  const ctx = await requireAppContext();
  const repo = getRepository();
  const campaigns = await repo.listCampaigns(ctx.brand.id);
  const isAdmin = ctx.brand.role === "admin";
  const outboundSendingEnabled = isOutboundSendingEnabled();

  // Display-only: distinguishes "active" campaigns that are still sending
  // from ones that have finished sending and are just listening for
  // replies now. campaign.status itself is untouched - see the matching
  // comment on the campaign detail page for why.
  const activeIds = campaigns.filter((c) => c.status === "active").map((c) => c.id);
  const lifecyclePhaseEntries = await Promise.all(activeIds.map(async (id): Promise<[string, string] | null> => {
    const [any, stillPending] = await Promise.all([
      repo.listCampaignRecipients(id, { limit: 1 }),
      repo.listCampaignRecipients(id, { status: "pending", limit: 1 }),
    ]);
    const phase = computeLifecyclePhase("active", any.total, stillPending.total);
    return phase ? [id, phase] : null;
  }));
  const lifecyclePhases = new Map(lifecyclePhaseEntries.filter((e): e is [string, string] => e !== null));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Campaigns</h1>
          <p className="text-sm text-muted-foreground">Centralized outreach for {ctx.brand.name}</p>
        </div>
        {isAdmin && (
          <Link href="/campaigns/new"
            className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90">
            New campaign
          </Link>
        )}
      </div>

      <Card>
        <CardHeader className="border-b px-5 py-3">
          <CardTitle className="text-sm font-semibold">All campaigns ({campaigns.length})</CardTitle>
          <CardDescription>Every campaign requires explicit activation before sending</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {campaigns.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">
              No campaigns yet. Create your first campaign to start outreach to approved prospects.
            </p>
          ) : (
            <div className="overflow-x-auto p-2">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="pl-3">Name</th>
                    <th>Status</th>
                    <th>Tone</th>
                    <th className="text-right">Mailboxes</th>
                    <th className="pr-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {campaigns.map((c) => (
                    <tr key={c.id}>
                      <td className="pl-3">
                        <Link href={`/campaigns/${c.id}`} className="font-medium hover:underline">{c.name}</Link>
                        <div className="text-xs text-muted-foreground">{c.offering}</div>
                      </td>
                      <td>
                        <Badge variant={STATUS_VARIANT[c.status] ?? "muted"}>{c.status.replace("_", " ")}</Badge>
                        {lifecyclePhases.has(c.id) && <Badge variant="muted" className="ml-1.5">{lifecyclePhases.get(c.id)}</Badge>}
                        {c.autoPausedAt && <div className="mt-0.5 text-[10px] text-amber-600 dark:text-amber-400">auto-paused</div>}
                      </td>
                      <td className="capitalize text-muted-foreground">{c.tone}</td>
                      <td className="text-right text-muted-foreground">{c.mailboxIds.length}</td>
                  <td className="pr-3"><CampaignStatusButtons campaignId={c.id} status={c.status} isAdmin={isAdmin} outboundSendingEnabled={outboundSendingEnabled} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
