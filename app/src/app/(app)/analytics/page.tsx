import Link from "next/link";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function AnalyticsPage() {
  const ctx = await requireAppContext();
  const repo = getRepository();
  const AI_USAGE_WINDOW_DAYS = 30;
  const [stats, campaigns, orderTotals, aiUsage] = await Promise.all([
    repo.getEmailStats(ctx.brand.id),
    repo.listCampaigns(ctx.brand.id),
    repo.sumOrderValueByBrand(ctx.brand.id),
    repo.sumAiUsageByFeature(ctx.brand.id, new Date(Date.now() - AI_USAGE_WINDOW_DAYS * 86_400_000).toISOString()),
  ]);
  const perCampaign = await Promise.all(campaigns.map(async (c) => {
    const [pending, sent, replied, bounced, suppressed] = await Promise.all([
      repo.listCampaignRecipients(c.id, { status: "pending", limit: 1 }),
      repo.listCampaignRecipients(c.id, { status: "sent", limit: 1 }),
      repo.listCampaignRecipients(c.id, { status: "replied", limit: 1 }),
      repo.listCampaignRecipients(c.id, { status: "bounced", limit: 1 }),
      repo.listCampaignRecipients(c.id, { status: "suppressed", limit: 1 }),
    ]);
    return { c, pending: pending.total, sent: sent.total, replied: replied.total, bounced: bounced.total, suppressed: suppressed.total };
  }));

  // Only "sent" and "replied" are ever written as email_events — confirmed
  // by reading every addEvent() call site in the codebase (send.ts,
  // email-actions.ts, sync.ts). "delivered", "opened", "bounced" and
  // "complaint" have NO writer anywhere, for any provider: the webhook
  // route (resend/sendgrid/mailgun/ses only — SMTP has no webhook endpoint
  // at all) records hard-bounces/complaints as suppression entries, never
  // as an email_event, and nothing ever confirms final inbox delivery or a
  // pixel-based open. So those four counts are not "currently zero" —
  // they are structurally unable to become anything else today, regardless
  // of whether the underlying activity is actually happening.
  const kpis = [
    { label: "Emails sent", value: stats.sent, tracked: true },
    {
      label: "Delivered",
      value: stats.delivered,
      tracked: false,
      tooltip: "SMTP accepts a message for relay; nothing in this app confirms final delivery to the recipient's inbox",
    },
    {
      label: "Opened",
      value: stats.opened,
      tracked: false,
      tooltip: "No email provider configured for this app reports open events",
    },
    { label: "Replies", value: stats.replies, tracked: true },
    {
      label: "Bounces",
      value: stats.bounced,
      tracked: false,
      tooltip: "Hard-bounce suppression works via provider webhooks (resend/sendgrid/mailgun/ses only), but is recorded as a suppression entry, not an event — this count has no writer for any provider, including SMTP",
    },
    {
      label: "Complaints",
      value: stats.complaints,
      tracked: false,
      tooltip: "No email provider configured for this app reports spam-complaint events as a count here",
    },
    {
      label: "Revenue (closed won)",
      value: orderTotals.length === 0
        ? 0
        : orderTotals.map((t) => `${t.currency} ${t.total.toLocaleString()}`).join(", "),
      tracked: true,
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Reports</h1>
        <p className="text-sm text-muted-foreground">
          {`Email, revenue and AI usage reporting for ${ctx.brand.name} · ${stats.activeCampaigns} active · ${stats.totalCampaigns} total campaigns`}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        {kpis.map((k) => (
          <Card key={k.label}>
            <CardContent className="px-5 py-4">
              <div className="kpi-label">{k.label}</div>
              <div className="kpi-value mt-1.5">{k.tracked ? k.value : "—"}</div>
              {!k.tracked && (
                <div className="mt-1 text-[11px] text-muted-foreground" title={k.tooltip}>
                  Not tracked yet
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className="border-b px-5 py-3">
          <CardTitle className="text-sm font-semibold">Per-campaign performance</CardTitle>
          <CardDescription>Recipient outcomes per campaign</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {perCampaign.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">No campaigns yet — launch one to see analytics here.</p>
          ) : (
            <div className="overflow-x-auto p-2">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="pl-3">Campaign</th>
                    <th className="text-right">Pending</th>
                    <th className="text-right">Sent</th>
                    <th className="text-right">Replied</th>
                    <th className="text-right">Bounced</th>
                    <th className="text-right pr-3">Suppressed</th>
                  </tr>
                </thead>
                <tbody>
                  {perCampaign.map(({ c, ...r }) => (
                    <tr key={c.id}>
                      <td className="pl-3"><Link href={`/campaigns/${c.id}`} className="font-medium hover:underline">{c.name}</Link></td>
                      <td className="text-right text-muted-foreground">{r.pending}</td>
                      <td className="text-right">{r.sent}</td>
                      <td className="text-right text-emerald-600">{r.replied}</td>
                      <td className="text-right text-red-600">{r.bounced}</td>
                      <td className="pr-3 text-right text-muted-foreground">{r.suppressed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="border-b px-5 py-3">
          <CardTitle className="text-sm font-semibold">AI usage, last {AI_USAGE_WINDOW_DAYS} days</CardTitle>
          <CardDescription>
            Real token counts the AI provider reported for each call — not an invented number.
            Dollar cost isn&apos;t shown: KIE.ai is a model marketplace with its own resale pricing
            this app has no confirmed figures for, and a guessed price would be misleading.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {aiUsage.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">No AI calls recorded for this brand in the last {AI_USAGE_WINDOW_DAYS} days.</p>
          ) : (
            <div className="overflow-x-auto p-2">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="pl-3">Feature</th>
                    <th className="text-right">Calls</th>
                    <th className="text-right">Input tokens</th>
                    <th className="text-right pr-3">Output tokens</th>
                  </tr>
                </thead>
                <tbody>
                  {aiUsage.map((u) => (
                    <tr key={u.feature}>
                      <td className="pl-3 font-medium">{u.feature.replaceAll("_", " ")}</td>
                      <td className="text-right">{u.calls}</td>
                      <td className="text-right text-muted-foreground">{u.inputTokens.toLocaleString()}</td>
                      <td className="pr-3 text-right text-muted-foreground">{u.outputTokens.toLocaleString()}</td>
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
