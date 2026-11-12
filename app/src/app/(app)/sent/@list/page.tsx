import { requireAppContext } from "@/server/guard";
import { ConversationList } from "../../inbox/conversation-list";

export const dynamic = "force-dynamic";

export default async function SentListSlot({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireAppContext();
  const sp = await searchParams;
  const status = sp.status === "archived" ? "archived" : "open";
  return <ConversationList brandId={ctx.brand.id} basePath="/sent" status={status} campaignId={sp.campaignId} q={sp.q} onlySent />;
}
