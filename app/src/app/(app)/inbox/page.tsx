import Link from "next/link";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/utils";
import { InboxFilter } from "./inbox-client";

export const dynamic = "force-dynamic";

export default async function InboxPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireAppContext();
  const sp = await searchParams;
  const status = sp.status === "archived" ? "archived" : "open";
  const repo = getRepository();

  const { items, total } = await repo.listThreads(ctx.brand.id, { status, limit: 50 });
  const latestMap = new Map((await repo.getLatestMessages(items.map((t) => t.id))).map((m) => [m.threadId, m]));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Inbox</h1>
          <p className="text-sm text-muted-foreground">All conversations across connected mailboxes for {ctx.brand.name}</p>
        </div>
        <InboxFilter current={status} />
      </div>

      <Card>
        <CardHeader className="border-b px-5 py-3">
          <CardTitle className="text-sm font-semibold">Conversations ({total})</CardTitle>
          <CardDescription>Replies, forwards and direct mail — synchronized from your connected mailboxes</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {items.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">
              No conversations yet. Replies to your campaigns and inbound mail to connected mailboxes appear here.
            </p>
          ) : (
            <div className="overflow-x-auto p-2">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="w-8 pl-3"></th>
                    <th>Contact</th>
                    <th>Subject</th>
                    <th>Preview</th>
                    <th>Mailbox</th>
                    <th>AI</th>
                    <th className="pr-3 text-right">Last message</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((t) => {
                    const last = latestMap.get(t.id);
                    return (
                      <tr key={t.id}>
                        <td className="pl-3">{t.starred ? "★" : ""}</td>
                        <td>
                          <div className="font-medium">{t.contactName ?? t.contactEmail ?? "Unknown sender"}</div>
                          <div className="text-xs text-muted-foreground">{t.companyName ?? ""}</div>
                        </td>
                        <td>
                          <Link href={`/inbox/${t.id}`} className="hover:underline">{t.subject || "(no subject)"}</Link>
                          {t.needsAttention && <Badge variant="warning" className="ml-2">needs attention</Badge>}
                        </td>
                        <td className="max-w-64 truncate text-muted-foreground">{last?.preview ?? ""}</td>
                        <td className="text-muted-foreground">{t.mailboxId ? "" : "—"}</td>
                        <td>{t.needsAttention ? <Badge variant="warning">review</Badge> : null}</td>
                        <td className="pr-3 text-right text-muted-foreground">{t.lastMessageAt ? formatDate(t.lastMessageAt) : "—"}</td>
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
