import { requireAppContext } from "@/server/guard";
import { ConversationList } from "../../inbox/conversation-list";
import { ConversationDetail } from "../../inbox/conversation-detail";

export const dynamic = "force-dynamic";

// Sent uses the same detail view as Inbox, paired with the Sent-filtered
// list so the user stays in the Sent context while reading (rather than
// being redirected into the Inbox list, as the previous single-pane
// version did).
export default async function SentThreadPage({
  params, searchParams,
}: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireAppContext();
  const { id } = await params;
  const sp = await searchParams;
  const status = sp.status === "archived" ? "archived" : "open";

  return (
    <div className="flex h-[calc(100vh-7rem)] overflow-hidden rounded-lg border bg-card">
      <div className="w-[340px] shrink-0">
        <ConversationList brandId={ctx.brand.id} basePath="/sent" status={status} campaignId={sp.campaignId} q={sp.q} selectedId={id} onlySent />
      </div>
      <div className="min-w-0 flex-1">
        <ConversationDetail threadId={id} brandId={ctx.brand.id} />
      </div>
    </div>
  );
}
