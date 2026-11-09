"use client";

import { useActionState } from "react";
import { saveAccountProfileAction } from "@/server/actions";
import type { AccountProfile } from "@/server/db/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

const FIELDS: { name: "businessModel" | "purchasingRelevance" | "expansionActivity" | "procurementActivity" | "sourcingInfo" | "competitorInfo"; label: string }[] = [
  { name: "businessModel", label: "Business model" },
  { name: "purchasingRelevance", label: "Purchasing relevance" },
  { name: "expansionActivity", label: "Expansion activity" },
  { name: "procurementActivity", label: "Procurement activity" },
  { name: "sourcingInfo", label: "Existing sourcing info" },
  { name: "competitorInfo", label: "Competitor / supplier info" },
];

export function AccountProfileForm({
  companyId,
  initial,
  canEdit,
}: {
  companyId: string;
  initial: AccountProfile | null;
  canEdit: boolean;
}) {
  const [state, formAction, pending] = useActionState(saveAccountProfileAction, {
    error: null as string | null, saved: false,
  });

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="companyId" value={companyId} />
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <div key={f.name}>
            <label className="mb-1 block text-xs text-muted-foreground">{f.label}</label>
            <Textarea
              name={f.name}
              rows={2}
              defaultValue={initial?.[f.name] ?? ""}
              placeholder="Unknown — leave empty"
              disabled={!canEdit}
            />
          </div>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">Research confidence</label>
          <select
            name="confidence"
            defaultValue={initial?.confidence ?? ""}
            disabled={!canEdit}
            className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
          >
            <option value="">Unrated</option>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">Evidence source URL (optional)</label>
          <Input name="evidenceUrl" type="url" placeholder="https://… backing this research" disabled={!canEdit} />
        </div>
      </div>
      {initial?.researchedAt && (
        <p className="text-xs text-muted-foreground">
          Last researched {new Date(initial.researchedAt).toLocaleDateString()} ·
          data as of {initial.dataFreshnessAt ? new Date(initial.dataFreshnessAt).toLocaleDateString() : "—"}
        </p>
      )}
      {canEdit ? (
        <div className="flex items-center gap-3">
          <Button type="submit" size="sm" variant="outline" disabled={pending}>
            {pending ? "Saving…" : "Save research"}
          </Button>
          {state.error && <span className="text-sm text-destructive">{state.error}</span>}
          {state.saved && !state.error && <span className="text-sm text-green-700">Saved.</span>}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Your role is read-only for research data.</p>
      )}
    </form>
  );
}
