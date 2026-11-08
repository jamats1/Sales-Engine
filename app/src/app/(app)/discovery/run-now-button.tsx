"use client";

import { useState, useTransition } from "react";
import { runNextJobAction } from "@/server/actions";
import { Button } from "@/components/ui/button";

export function RunNowButton() {
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-3">
      {msg && <span className="text-sm text-muted-foreground">{msg}</span>}
      <Button
        variant="outline"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const res = await runNextJobAction();
            setMsg(res.jobId ? `Processed job ${res.jobId.slice(0, 8)}…` : "No queued jobs.");
            setTimeout(() => setMsg(null), 5000);
          })
        }
      >
        {pending ? "Running…" : "Run next job now"}
      </Button>
    </div>
  );
}
