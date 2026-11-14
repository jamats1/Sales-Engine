"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

/**
 * Scoped to the detail pane only (the `children` slot) — the conversation
 * list lives in the separate `@list` slot and is unaffected by this
 * boundary, so a crash opening one conversation never takes down the list
 * next to it. Added after a real, rare production crash in this route
 * (TypeError inside Next's own internal rendering path, not reproducible
 * on demand) was found recurring silently in server logs with no
 * user-facing fallback at all.
 */
export default function InboxDetailError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto flex h-full max-w-sm flex-col items-center justify-center space-y-4 text-center">
      <div className="space-y-1.5">
        <h2 className="text-base font-semibold">Couldn&apos;t load this conversation</h2>
        <p className="text-sm text-muted-foreground">
          Nothing was lost — this message thread is still there. Try again, or pick another conversation from the list.
        </p>
      </div>
      <Button size="sm" onClick={reset}>Try again</Button>
      {error.digest && <p className="text-xs text-muted-foreground">Reference: {error.digest}</p>}
    </div>
  );
}
