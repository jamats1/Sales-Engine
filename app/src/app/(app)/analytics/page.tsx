import Link from "next/link";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function AnalyticsPage() {
  const ctx = await requireAppContext();
  const repo = getRepository();
  const [stats, campaigns] = await Promise.all([
    repo.getEmailStats(ctx.brand.id),
    repo.listCampaigns(ctx.brand.id),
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

  const kpis = [
    { label: "Emails sent", value: stats.sent },
    { label: "Delivered", value: stats.delivered },
    {
      label: "Opened",
      value: stats.opened,
      // No webhook provider (resend/sendgrid/mailgun/ses) reports an "opened"
      // event today, and SMTP mailboxes have no open-tracking mechanism at
      // all — this count is always 0, not a sign campaigns aren't landing.
      caption: stats.opened === 0 ? "Not tracked yet" : undefined,
    },
    { label: "Replies", value: stats.replies },
    { label: "Bounces", value: stats.bounced },
    { label: "Complaints", value: stats.complaints },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Email Analytics</h1>
        <p className="text-sm text-muted-foreground">
          {stats.activeCampaigns} active · {stats.totalCampaigns} total campaigns in {ctx.brand.name}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        {kpis.map((k) => (
          <Card key={k.label}>
            <CardContent className="px-5 py-4">
              <div className="kpi-label">{k.label}</div>
              <div className="kpi-value mt-1.5">{k.value}</div>
              {k.caption && (
                <div className="mt-1 text-[11px] text-muted-foreground" title="No email provider configured for this app reports open events yet">
                  {k.caption}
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
    </div>
  );
}
