import Link from "next/link";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CalendarClock } from "lucide-react";

export const dynamic = "force-dynamic";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default async function SchedulePage() {
  const ctx = await requireAppContext();
  const repo = getRepository();
  const [mailboxes, campaigns] = await Promise.all([
    repo.listMailboxes(ctx.brand.id),
    repo.listCampaigns(ctx.brand.id),
  ]);
  const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
  const hourStart = new Date(); hourStart.setMinutes(0, 0, 0);
  const usage = await Promise.all(mailboxes.map(async (m) => ({
    m,
    today: await repo.countMailboxEvents(m.id, "sent", dayStart.toISOString()),
    hour: await repo.countMailboxEvents(m.id, "sent", hourStart.toISOString()),
  })));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 shadow-sm">
            <CalendarClock className="h-5 w-5 text-amber-400" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Sending Schedule</h1>
            <p className="text-sm text-muted-foreground">
              Live sending capacity for <span className="font-medium">{ctx.brand.name}</span>
            </p>
          </div>
        </div>
      </div>

      <Card>
        <CardHeader className="border-b px-5 py-3">
          <CardTitle className="text-sm font-semibold">Mailbox capacity</CardTitle>
          <CardDescription>Sent today / hourly limit · sent this hour</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {usage.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">Connect a mailbox to see sending capacity.</p>
          ) : (
            <div className="overflow-x-auto p-2">
              <table className="data-table">
                <thead>
                  <tr><th className="pl-3">Mailbox</th><th>Status</th><th className="text-right">Sent today</th><th className="text-right">Daily limit</th><th className="text-right">Sent this hour</th><th className="text-right pr-3">Hourly limit</th></tr>
                </thead>
                <tbody>
                  {usage.map(({ m, today, hour }) => {
                    const pct = m.dailyLimit > 0 ? Math.min(100, Math.round((today / m.dailyLimit) * 100)) : 0;
                    return (
                      <tr key={m.id}>
                        <td className="pl-3">
                          <div className="font-medium">{m.emailAddress}</div>
                          <div className="text-xs text-muted-foreground">{m.timezone}</div>
                        </td>
                        <td><Badge variant={m.sendingStatus === "active" ? "success" : m.sendingStatus === "paused" ? "warning" : "destructive"}>{m.sendingStatus}</Badge></td>
                        <td className="text-right">
                          <div className="font-medium">{today}</div>
                          <div className="mx-auto mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-muted">
                            <div className={`h-full rounded-full ${pct >= 100 ? "bg-emerald-500" : "bg-primary"}`} style={{ width: `${pct}%` }} />
                          </div>
                        </td>
                        <td className="text-right text-muted-foreground">{m.dailyLimit || "∞"}</td>
                        <td className="text-right text-muted-foreground">{hour}</td>
                        <td className="pr-3 text-right text-muted-foreground">{m.hourlyLimit || "∞"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="border-b px-5 py-3">
          <CardTitle className="text-sm font-semibold">Campaign sending windows</CardTitle>
          <CardDescription>Days and hours campaigns are permitted to send</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {campaigns.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">No campaigns yet.</p>
          ) : (
            <div className="overflow-x-auto p-2">
              <table className="data-table">
                <thead>
                  <tr><th className="pl-3">Campaign</th><th>Status</th><th>Days</th><th>Window</th><th>Timezone</th><th className="text-right pr-3">Daily limit</th></tr>
                </thead>
                <tbody>
                  {campaigns.map((c) => (
                    <tr key={c.id}>
                      <td className="pl-3"><Link href={`/campaigns/${c.id}`} className="font-medium hover:underline">{c.name}</Link></td>
                      <td><Badge variant={c.status === "active" ? "success" : c.status === "paused" ? "warning" : "muted"}>{c.status.replace("_", " ")}</Badge></td>
                      <td className="text-muted-foreground">{c.permittedDays.map((d) => DAYS[d]).join(" ")}</td>
                      <td className="text-muted-foreground">{c.windowStartHour}:00 – {c.windowEndHour}:00</td>
                      <td className="text-muted-foreground">{c.timezone}</td>
                      <td className="pr-3 text-right text-muted-foreground">{c.dailyLimit || "∞"}</td>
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
