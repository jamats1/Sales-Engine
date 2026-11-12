import { Send } from "lucide-react";

export const dynamic = "force-dynamic";

export default function SentEmptyState() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
      <Send className="h-8 w-8 text-muted-foreground/40" />
      <p className="text-sm text-muted-foreground">Select a conversation to read it here.</p>
    </div>
  );
}
