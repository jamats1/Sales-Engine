import { requireAppContext } from "@/server/guard";
import { ConversationDetail } from "../../inbox/conversation-detail";

export const dynamic = "force-dynamic";

export default async function SentThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAppContext();
  const { id } = await params;
  return <ConversationDetail threadId={id} brandId={ctx.brand.id} basePath="/sent" />;
}
