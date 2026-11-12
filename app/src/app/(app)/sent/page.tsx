import { requireAppContext } from "@/server/guard";
import { ConversationList } from "../inbox/conversation-list";
import { Send } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function SentPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireAppContext();
  const sp = await searchParams;
  const status = sp.status === "archived" ? "archived" : "open";

  return (
    <div className="flex h-[calc(100vh-7rem)] overflow-hidden rounded-lg border bg-card">
      <div className="w-[340px] shrink-0">
        <ConversationList brandId={ctx.brand.id} basePath="/sent" status={status} campaignId={sp.campaignId} q={sp.q} onlySent />
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
        <Send className="h-8 w-8 text-muted-foreground/40" />
        <p className="text-sm text-muted-foreground">Select a conversation to read it here.</p>
      </div>
    </div>
  );
}
