import Link from "next/link";
import { getRepository } from "@/server/db";
import { Avatar } from "@/components/avatar";
import { formatDate } from "@/lib/utils";
import { CampaignFilter } from "./conversation-filters";
import { ActiveRowLink } from "./active-row-link";
import { Star, Zap, Mail, Search } from "lucide-react";

export type LeadTemp = "hot" | "warm" | "cold" | null;

const HOT: ReadonlySet<string> = new Set(["positive_interest", "rfq", "meeting_request", "negotiation", "catalogue_request"]);
const COLD: ReadonlySet<string> = new Set(["not_interested", "wrong_contact", "automated_response", "out_of_office"]);

/** Lead temperature is DERIVED from the existing AI classification — no new
 * stored field. Not editable (nothing persists an override today). */
export function leadTemp(classification: string | null | undefined): LeadTemp {
  if (!classification) return null;
  if (HOT.has(classification)) return "hot";
  if (COLD.has(classification)) return "cold";
  return "warm";
}

const TEMP_STYLE: Record<Exclude<LeadTemp, null>, string> = {
  hot: "bg-amber-500/15 text-amber-400",
  warm: "bg-sky-500/15 text-sky-400",
  cold: "bg-muted text-muted-foreground",
};
const TEMP_LABEL: Record<Exclude<LeadTemp, null>, string> = { hot: "Hot", warm: "Warm", cold: "Cold" };

export function TempPill({ temp }: { temp: LeadTemp }) {
  if (!temp) return null;
  return <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${TEMP_STYLE[temp]}`}>{TEMP_LABEL[temp]}</span>;
}

export async function ConversationList({
  brandId, basePath, status, campaignId, q, onlySent,
}: {
  brandId: string; basePath: "/inbox" | "/sent"; status: "open" | "archived";
  campaignId?: string; q?: string; onlySent?: boolean;
}) {
  const repo = getRepository();
  const [{ items }, campaigns] = await Promise.all([
    repo.listThreads(brandId, { status, campaignId: campaignId || undefined, q: q || undefined, limit: 100 }),
    repo.listCampaigns(brandId),
  ]);

  const filtered = onlySent
    ? await (async () => {
        const latestMap = new Map((await repo.getLatestMessages(items.map((t) => t.id))).map((m) => [m.threadId, m]));
        return items.filter((t) => latestMap.get(t.id)?.direction === "outbound");
      })()
    : items;

  const latestMap = new Map((await repo.getLatestMessages(filtered.map((t) => t.id))).map((m) => [m.threadId, m]));
  const counts = new Map(await Promise.all(filtered.map(async (t) => [t.id, (await repo.listMessages(t.id)).length] as const)));
  const aiByThread = new Map<string, string | null>();
  for (const t of filtered) {
    const msgs = await repo.listMessages(t.id);
    const lastClassified = [...msgs].reverse().find((m) => m.aiClassification);
    if (lastClassified) aiByThread.set(t.id, lastClassified.aiClassification);
  }

  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden border-r">
      {/*
        Three stacked rows, each full sidebar width - found during the inbox
        header-overlap fix: the campaign dropdown used to share a flex row
        with the Open/Archived tabs via `flex-1` with no `min-width: 0`. A
        flex item's automatic minimum width defaults to its CONTENT's
        min-content size, not 0 - so a long campaign name's native <select>
        sizing could force that row (and, with it, the whole sidebar flex
        item one level up) wider than its intended 340px, visibly spilling
        into the message panel's header next to it. Giving the dropdown its
        own full-width row removes the competition for space entirely: a
        block-level <select> at w-full just clips its own closed-state text
        to that width, regardless of how long the selected option's name is.
      */}
      <div className="space-y-2 border-b p-3">
        <CampaignFilter basePath={basePath} campaigns={campaigns} value={campaignId ?? ""} status={status} q={q ?? ""} />
        <div className="inline-flex h-8 rounded-md border bg-muted/50 p-0.5">
          {[{ v: "open", l: "Open" }, { v: "archived", l: "Archived" }].map((o) => (
            <Link key={o.v} href={`${basePath}?status=${o.v}${campaignId ? `&campaignId=${campaignId}` : ""}`}
              className={`rounded-[4px] px-2.5 text-[12px] font-medium leading-7 ${status === o.v ? "bg-card shadow-sm" : "text-muted-foreground"}`}>
              {o.l}
            </Link>
          ))}
        </div>
        <form action={basePath} className="relative">
          {campaignId && <input type="hidden" name="campaignId" value={campaignId} />}
          {status === "archived" && <input type="hidden" name="status" value="archived" />}
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground/60" />
          <input name="q" defaultValue={q ?? ""} placeholder="Search by name, company or email"
            className="h-8 w-full min-w-0 rounded-md border border-input bg-background pl-8 pr-2 text-[12.5px] placeholder:text-muted-foreground/60" />
        </form>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-2 p-10 text-center">
            <Mail className="h-7 w-7 text-muted-foreground/40" />
            <p className="text-xs text-muted-foreground">No conversations match these filters.</p>
          </div>
        ) : (
          <ul>
            {filtered.map((t) => {
              const last = latestMap.get(t.id);
              const displayName = t.contactName ?? t.contactEmail ?? last?.fromAddress ?? "Unknown sender";
              const ai = aiByThread.get(t.id) ?? null;
              return (
                <li key={t.id}>
                  <ActiveRowLink
                    href={`${basePath}/${t.id}`}
                    className="block border-l-2 px-3.5 py-3 transition-colors"
                    activeClassName="border-l-primary bg-accent/50"
                    inactiveClassName="border-l-transparent hover:bg-accent/30"
                  >
                    <div className="flex items-start gap-2.5">
                      <Avatar name={t.contactName ?? null} email={t.contactEmail ?? last?.fromAddress ?? null} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          {!t.isRead && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
                          <span className={`truncate text-[13px] ${t.isRead ? "font-medium text-muted-foreground" : "font-semibold"}`}>{displayName}</span>
                          <span className="shrink-0 text-[10.5px] text-muted-foreground/60">{counts.get(t.id) ?? 1}</span>
                        </div>
                        <div className={`truncate text-[12px] ${t.isRead ? "text-muted-foreground/70" : "text-muted-foreground"}`}>
                          {t.contactEmail ?? last?.fromAddress} {t.companyName ? `· ${t.companyName}` : ""}
                        </div>
                      </div>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2 pl-[34px]">
                      <span className="whitespace-nowrap text-[10.5px] text-muted-foreground">{t.lastMessageAt ? formatDate(t.lastMessageAt) : "—"}</span>
                      <span className="flex items-center gap-1">
                        {t.starred && <Star className="h-3 w-3 fill-amber-400 text-amber-400" />}
                        {t.needsAttention && <Zap className="h-3 w-3 text-amber-400" />}
                        <TempPill temp={leadTemp(ai)} />
                      </span>
                    </div>
                  </ActiveRowLink>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {/* Found during final verification: this used to show `total` (the
       * count from listThreads, BEFORE the onlySent filter below is
       * applied) — Sent showed "10 conversations" in the footer while
       * only ever listing the 2 that are actually outbound-latest.
       * filtered.length matches what's actually rendered above. */}
      <div className="border-t px-3.5 py-2 text-[11px] text-muted-foreground">{filtered.length} conversation{filtered.length === 1 ? "" : "s"}</div>
    </div>
  );
}
