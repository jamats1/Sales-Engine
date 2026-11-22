"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { reviewQualityValidationAction } from "@/server/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { QualityValidationItem } from "@/server/db/types";

const DISPOSITION_VARIANT: Record<string, "success" | "warning" | "destructive" | "muted"> = {
  accept: "success", qualify: "success", research: "warning", quarantine: "warning", reject: "destructive",
};

/** One Autonomous Quality Control recommendation — never applied without
 *  this click. "Accept" only writes the specific proposed correction(s)
 *  listed here (through the normal company-edit path); "Reject" closes
 *  the recommendation with no changes. */
function FindingCard({ item }: { item: QualityValidationItem }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const router = useRouter();

  function act(decision: "accepted" | "rejected") {
    start(async () => {
      const r = await reviewQualityValidationAction(item.id, decision);
      setMsg(r.error);
      if (!r.error) router.refresh();
    });
  }

  return (
    <div className="rounded-md border p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="font-medium">{item.entityName} <span className="text-xs text-muted-foreground">({item.entityType})</span></div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">confidence {item.confidenceScore}/100</span>
          <Badge variant={DISPOSITION_VARIANT[item.recommendedDisposition] ?? "muted"}>{item.recommendedDisposition}</Badge>
        </div>
      </div>
      {item.detectedIssues.length > 0 && (
        <ul className="mt-1 list-disc pl-4 text-xs text-muted-foreground">
          {item.detectedIssues.map((iss, i) => <li key={i}>{iss}</li>)}
        </ul>
      )}
      {item.proposedCorrections.length > 0 && (
        <div className="mt-2 space-y-1 rounded bg-muted/40 p-2 text-xs">
          <div className="font-medium">Proposed correction{item.proposedCorrections.length > 1 ? "s" : ""} (not applied yet):</div>
          {item.proposedCorrections.map((c, i) => (
            <div key={i}>
              <span className="text-muted-foreground">{c.field}:</span> &quot;{c.currentValue ?? "—"}&quot; → &quot;{c.proposedValue}&quot;
              <span className="text-muted-foreground"> — {c.reason}</span>
            </div>
          ))}
        </div>
      )}
      <div className="mt-2 flex gap-1.5">
        {item.proposedCorrections.length > 0
          ? <Button size="sm" disabled={pending} onClick={() => act("accepted")}>Apply correction</Button>
          : <Button size="sm" variant="outline" disabled={pending} onClick={() => act("accepted")}>Acknowledge</Button>}
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => act("rejected")}>Dismiss</Button>
      </div>
      {msg && <span className="mt-1 block text-xs text-red-600">{msg}</span>}
    </div>
  );
}

export function QualityFindings({ items }: { items: QualityValidationItem[] }) {
  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">No quality-control findings need attention right now.</p>;
  }
  return <div className="space-y-3">{items.map((it) => <FindingCard key={it.id} item={it} />)}</div>;
}
