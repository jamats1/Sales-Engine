import { notFound } from "next/navigation";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/utils";
import { AlertTriangle } from "lucide-react";
import { computeLifecyclePhase } from "@/server/email/lifecycle-label";
import { isOutboundSendingEnabled } from "@/server/email/outbound-mode";
import {
  CampaignStatusButtons, SequenceEditor, CampaignConfigForm, AddRecipients, SendNowButton,
  PersonalizedDrafts,
} from "../campaign-client";

export const dynamic = "force-dynamic";

const STATUS_VARIANT: Record<string, "success" | "warning" | "destructive" | "muted" | "default"> = {
  draft: "muted", pending_approval: "warning", scheduled: "default", active: "success",
  paused: "warning", completed: "default", cancelled: "muted", failed: "destructive",
};

const RECIPIENT_VARIANT: Record<string, "success" | "warning" | "destructive" | "muted"> = {
  pending: "muted", sent: "muted", replied: "success", bounced: "destructive",
  unsubscribed: "warning", suppressed: "warning", skipped: "muted", failed: "destructive",
};

export default async function CampaignDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAppContext();
  const { id } = await params;
  const repo = getRepository();
  const campaign = await repo.getCampaign(id);
  if (!campaign || campaign.brandId !== ctx.brand.id) notFound();
  const isAdmin = ctx.brand.role === "admin";
  const outboundSendingEnabled = isOutboundSendingEnabled();

  const [steps, recipients, mailboxes, contacts, catalogLinks, providerSettings, personalizedDrafts] = await Promise.all([
    repo.listSequenceSteps(id),
    repo.listCampaignRecipients(id, { limit: 100 }),
    repo.listMailboxes(ctx.brand.id),
    repo.listContacts(ctx.brand.id, { reviewStatus: "approved", limit: 200 }),
    repo.listCatalogLinks(ctx.brand.id),
    repo.listProviderSettings(),
    repo.listPersonalizedEmailDrafts(ctx.brand.id, { campaignId: id }),
  ]);
  const contactNames = new Map(contacts.items.map((c) => [c.id, c]));
  const activeMailboxes = mailboxes.filter((m) => m.sendingStatus === "active");
  const providerLabels = Object.fromEntries(providerSettings.map((p) => [p.provider, p.label]));

  const stillPending = campaign.status === "active" && recipients.total > 0
    ? await repo.listCampaignRecipients(id, { status: "pending", limit: 1 })
    : null;
  const lifecyclePhase = computeLifecyclePhase(campaign.status, recipients.total, stillPending?.total ?? 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{campaign.name}</h1>
          <p className="text-sm text-muted-foreground">
            {campaign.offering} · <Badge variant={STATUS_VARIANT[campaign.status] ?? "muted"}>{campaign.status.replace("_", " ")}</Badge>
            {lifecyclePhase && <Badge variant="muted" className="ml-1.5">{lifecyclePhase}</Badge>}
          </p>
        </div>
        {isAdmin && <CampaignStatusButtons campaignId={id} status={campaign.status} isAdmin outboundSendingEnabled={outboundSendingEnabled} />}
      </div>

      {campaign.autoPausedAt && (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-600 dark:text-amber-400">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">Auto-paused {formatDate(campaign.autoPausedAt)}</p>
            <p className="mt-0.5 text-amber-600/90 dark:text-amber-400/90">{campaign.autoPauseReason}</p>
            <p className="mt-1 text-xs text-amber-600/70 dark:text-amber-400/70">This will not resume on its own — click Launch above when you&apos;re ready to turn it back on.</p>
          </div>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader className="border-b px-5 py-3">
            <CardTitle className="text-sm font-semibold">Message sequence</CardTitle>
            <CardDescription>Multi-step follow-ups stop automatically on reply, bounce, unsubscribe or suppression</CardDescription>
          </CardHeader>
          <CardContent className="p-5">
            {isAdmin
              ? <SequenceEditor campaignId={id} initialSteps={steps.map((s) => ({ stepIndex: s.stepIndex, subject: s.subject, body: s.body, delayDays: s.delayDays }))} catalogLinks={catalogLinks} />
              : <ul className="space-y-2 text-sm">{steps.map((s) => <li key={s.id}>Step {s.stepIndex + 1}: {s.subject}</li>)}</ul>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b px-5 py-3">
            <CardTitle className="text-sm font-semibold">Sending infrastructure & schedule</CardTitle>
            <CardDescription>{activeMailboxes.length} active mailbox(es) available</CardDescription>
          </CardHeader>
          <CardContent className="p-5">
            {isAdmin
              ? <CampaignConfigForm campaignId={id} mailboxes={mailboxes} initial={{
                  mailboxIds: campaign.mailboxIds, dailyLimit: campaign.dailyLimit,
                  timezone: campaign.timezone, permittedDays: campaign.permittedDays,
                  windowStartHour: campaign.windowStartHour, windowEndHour: campaign.windowEndHour,
                  scheduleAt: campaign.scheduleAt,
                }} />
              : <p className="text-sm text-muted-foreground">{campaign.mailboxIds.length} mailbox(es) · {campaign.timezone} · days {campaign.permittedDays.join(",")} · {campaign.windowStartHour}:00–{campaign.windowEndHour}:00</p>}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="border-b px-5 py-3">
          <CardTitle className="text-sm font-semibold">Personalized drafts ({personalizedDrafts.length})</CardTitle>
          <CardDescription>
            Individually AI-written per company — not the shared template above. Each needs its own approve/reject
            before it can ever be sent; nothing here sends automatically.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-5">
          <PersonalizedDrafts drafts={personalizedDrafts} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="border-b px-5 py-3">
          <CardTitle className="text-sm font-semibold">Recipients ({recipients.total})</CardTitle>
          <CardDescription>Only approved contacts; suppressed addresses are refused at the door</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 p-5">
          {isAdmin && (
            <AddRecipients campaignId={id} providerLabels={providerLabels} approvedContacts={contacts.items.map((c) => ({
              id: c.id, fullName: c.fullName, email: c.email, companyName: c.companyName, discoveredBy: c.discoveredBy,
            }))} />
          )}
          {recipients.items.length > 0 && (
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr><th>Contact</th><th>Status</th><th className="text-right">Step</th><th className="text-right">Next send</th><th className="text-right">Action</th></tr>
                </thead>
                <tbody>
                  {recipients.items.map((r) => {
                    const c = contactNames.get(r.contactId);
                    return (
                      <tr key={r.id}>
                        <td>
                          <div className="font-medium">{c?.fullName ?? "Contact"}</div>
                          <div className="text-xs text-muted-foreground">{c?.email ?? ""}</div>
                        </td>
                        <td><Badge variant={RECIPIENT_VARIANT[r.status] ?? "muted"}>{r.status}</Badge></td>
                        <td className="text-right text-muted-foreground">{r.currentStep + 1}</td>
                        <td className="text-right text-muted-foreground">{r.nextSendAt ? formatDate(r.nextSendAt) : "—"}</td>
              <td className="text-right">{isAdmin && outboundSendingEnabled && r.status === "pending" && <SendNowButton recipientId={r.id} />}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
