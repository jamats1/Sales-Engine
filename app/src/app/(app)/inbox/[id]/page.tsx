import { requireAppContext } from "@/server/guard";
import { ConversationList } from "../conversation-list";
import { ConversationDetail } from "../conversation-detail";

export const dynamic = "force-dynamic";

export default async function ThreadPage({
  params, searchParams,
}: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireAppContext();
  const { id } = await params;
  const sp = await searchParams;
  const status = sp.status === "archived" ? "archived" : "open";

  return (
    <div className="flex h-[calc(100vh-7rem)] overflow-hidden rounded-lg border bg-card">
      <div className="w-[340px] shrink-0">
        <ConversationList brandId={ctx.brand.id} basePath="/inbox" status={status} campaignId={sp.campaignId} q={sp.q} selectedId={id} />
      </div>
      <div className="min-w-0 flex-1">
        <ConversationDetail threadId={id} brandId={ctx.brand.id} />
      </div>
    </div>
  );
}
