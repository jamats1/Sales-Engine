import Link from "next/link";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar } from "@/components/avatar";
import { formatDate } from "@/lib/utils";
import { InboxFilter } from "./inbox-client";
import { Star, Zap, Mail } from "lucide-react";

export const dynamic = "force-dynamic";

const AI_TINT: Record<string, string> = {
  positive_interest: "text-emerald-400", rfq: "text-emerald-400", meeting_request: "text-emerald-400",
  negotiation: "text-emerald-400", catalogue_request: "text-emerald-400",
  not_interested: "text-muted-foreground", wrong_contact: "text-muted-foreground",
  out_of_office: "text-amber-400", needs_review: "text-amber-400",
};

export default async function InboxPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireAppContext();
  const sp = await searchParams;
  const status = sp.status === "archived" ? "archived" : "open";
  const repo = getRepository();

  const { items, total } = await repo.listThreads(ctx.brand.id, { status, limit: 50 });
  const latestMap = new Map((await repo.getLatestMessages(items.map((t) => t.id))).map((m) => [m.threadId, m]));
  // AI classifications per thread (latest classified message wins)
  const threadIds = items.map((t) => t.id);
  const aiByThread = new Map<string, string | null>();
  for (const id of threadIds) {
    const msgs = await repo.listMessages(id);
    const last = [...msgs].reverse().find((m) => m.aiClassification);
    if (last) aiByThread.set(id, last.aiClassification);
  }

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
          <CardDescription>Replies and inbound mail — synchronized from connected mailboxes</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 p-12 text-center">
              <Mail className="h-8 w-8 text-muted-foreground/40" />
              <p className="text-sm text-muted-foreground">
                No conversations yet. Replies to your campaigns and inbound mail to connected mailboxes appear here.
              </p>
            </div>
          ) : (
            <ul className="divide-y">
              {items.map((t) => {
                const last = latestMap.get(t.id);
                const ai = aiByThread.get(t.id);
                const displayName = t.contactName ?? t.contactEmail ?? last?.fromAddress ?? "Unknown sender";
                return (
                  <li key={t.id}>
                    <Link
                      href={`/inbox/${t.id}`}
                      className="group flex items-start gap-3 px-5 py-3.5 transition-colors hover:bg-accent/40"
                    >
                      <Avatar name={t.contactName ?? null} email={t.contactEmail ?? last?.fromAddress ?? null} size="md" />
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
                          {ai && <span className={`text-[11px] font-medium ${AI_TINT[ai] ?? "text-muted-foreground"}`}>{ai.replace(/_/g, " ")}</span>}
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
