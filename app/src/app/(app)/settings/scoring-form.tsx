"use client";

import { useActionState, useState, useTransition } from "react";
import { rescoreBrandAction, updateBrandWeightsAction } from "@/server/actions";
import type { ScoringWeights } from "@/server/db/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const DIMENSIONS: { key: keyof ScoringWeights; label: string }[] = [
  { key: "industry", label: "Industry fit" },
  { key: "buyerRole", label: "Buyer role / type" },
  { key: "sourcing", label: "Sourcing relevance" },
  { key: "signal", label: "Buying signal" },
  { key: "geography", label: "Geography" },
];

export function ScoringConfigForm({
  weights,
  canEdit,
}: {
  weights: ScoringWeights;
  canEdit: boolean;
}) {
  const [state, formAction, pending] = useActionState(updateBrandWeightsAction, {
    error: null as string | null,
    saved: false,
  });
  const [rescoreMsg, setRescoreMsg] = useState<string | null>(null);
  const [rescoring, startRescore] = useTransition();

  return (
    <div className="space-y-3">
      <form action={formAction} className="space-y-2">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {DIMENSIONS.map((d) => (
            <div key={d.key}>
              <label className="mb-1 block text-xs text-muted-foreground">{d.label}</label>
              <Input
                name={d.key}
                type="number"
                min={0}
                max={100}
                step={1}
                defaultValue={weights[d.key]}
                disabled={!canEdit}
              />
            </div>
          ))}
        </div>
        <div className="flex items-center gap-3">
          {canEdit && (
            <Button type="submit" size="sm" variant="outline" disabled={pending}>
              {pending ? "Saving…" : "Save weights"}
            </Button>
          )}
          {state.error && <span className="text-sm text-destructive">{state.error}</span>}
          {state.saved && !state.error && <span className="text-sm text-green-700">Saved.</span>}
        </div>
      </form>

      {canEdit && (
        <div className="flex items-center gap-3 border-t pt-3">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={rescoring}
            onClick={() =>
              startRescore(async () => {
                const res = await rescoreBrandAction();
                setRescoreMsg(
                  res.error ? res.error : `Recomputed fit scores for ${res.rescored} companies.`,
                );
              })
            }
          >
            {rescoring ? "Recomputing…" : "Re-score all companies"}
          </Button>
          {rescoreMsg && <span className="text-sm text-muted-foreground">{rescoreMsg}</span>}
        </div>
      )}
      {!canEdit && (
        <p className="text-xs text-muted-foreground">
          Only brand admins can edit weights or trigger a re-score.
        </p>
      )}
    </div>
  );
}
