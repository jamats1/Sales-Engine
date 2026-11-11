import Link from "next/link";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar } from "@/components/avatar";
import { formatDate } from "@/lib/utils";
import { Star, Zap, Send } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function SentPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireAppContext();
  const sp = await searchParams;
  const status = sp.status === "archived" ? "archived" : "open";
  const repo = getRepository();

  // Get all threads, then filter to those where the latest message is outbound
  const { items, total } = await repo.listThreads(ctx.brand.id, { status, limit: 50 });
  const latestMap = new Map((await repo.getLatestMessages(items.map((t) => t.id))).map((m) => [m.threadId, m]));

  // Filter to outbound-initiated threads
  const sentThreads = items.filter((t) => {
    const latest = latestMap.get(t.id);
    return latest?.direction === "outbound";
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Sent</h1>
          <p className="text-sm text-muted-foreground">Outbound conversations from {ctx.brand.name}</p>
        </div>
        <div className="inline-flex rounded-md border bg-muted/50 p-0.5">
          {[{ v: "open", l: "Open" }, { v: "archived", l: "Archived" }].map((o) => (
            <Link key={o.v} href={`/sent?status=${o.v}`}
              className={`rounded-[5px] px-3 py-1 text-xs font-medium ${status === o.v ? "bg-card shadow-sm" : "text-muted-foreground"}`}>
              {o.l}
            </Link>
          ))}
        </div>
      </div>

      <Card>
        <CardHeader className="border-b px-5 py-3">
          <CardTitle className="text-sm font-semibold">Sent Conversations ({sentThreads.length})</CardTitle>
          <CardDescription>Outbound emails and replies you have sent</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {sentThreads.length === 0 ? (
            <div className="flex flex-col items-center gap-2 p-12 text-center">
              <Send className="h-8 w-8 text-muted-foreground/40" />
              <p className="text-sm text-muted-foreground">No sent conversations yet.</p>
            </div>
          ) : (
            <ul className="divide-y">
              {sentThreads.map((t) => {
                const last = latestMap.get(t.id);
                const displayName = t.contactName ?? t.contactEmail ?? last?.fromAddress ?? "Unknown recipient";
                return (
                  <li key={t.id}>
                    <Link
                      href={`/inbox/${t.id}`}
                      className="group flex items-start gap-3 px-5 py-3.5 transition-colors hover:bg-accent/40"
                    >
                      <Avatar name={t.contactName ?? null} email={t.contactEmail ?? null} size="md" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold">{displayName}</span>
                          {t.companyName && <span className="truncate text-xs text-muted-foreground">{t.companyName}</span>}
                        </div>
                        <div className="truncate text-[13px] font-medium text-foreground/90">{t.subject || "(no subject)"}</div>
                        <div className="truncate text-xs text-muted-foreground">{last?.preview ?? ""}</div>
                      </div>
                      <div className="flex flex-col items-end gap-1.5 pt-0.5">
                        <span className="whitespace-nowrap text-[11px] text-muted-foreground">{t.lastMessageAt ? formatDate(t.lastMessageAt) : "—"}</span>
                        <span className="flex items-center gap-1.5">
                          {t.starred && <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />}
                          {t.needsAttention && <Zap className="h-3.5 w-3.5 text-amber-400" />}
                        </span>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
