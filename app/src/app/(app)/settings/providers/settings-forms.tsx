"use client";

import { useActionState } from "react";
import {
  runContactEnrichmentAction, updateBudgetSettingsAction, updateProviderSettingsAction,
  type EnrichmentActionState,
} from "@/server/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { BudgetSettings, ProviderSettings } from "@/server/db/types";

export function BudgetForm({ budget }: { budget: BudgetSettings }) {
  const [state, action, pending] = useActionState(updateBudgetSettingsAction, { error: null, saved: false });
  return (
    <form action={action} className="space-y-3">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="freeOnly" defaultChecked={budget.freeOnly} className="h-4 w-4" />
        Free-only mode (paid providers never run)
      </label>
      <div className="flex items-center gap-2">
        <label className="w-40 text-sm text-muted-foreground">Monthly budget (USD)</label>
        <Input name="monthlyBudgetDollars" type="number" min={0} step="1"
          defaultValue={(budget.monthlyBudgetCents / 100).toString()} className="w-28" />
      </div>
      <div className="flex items-center gap-2">
        <label className="w-40 text-sm text-muted-foreground">Daily paid-call limit</label>
        <Input name="dailyCallLimit" type="number" min={0} step="1"
          defaultValue={budget.dailyCallLimit?.toString() ?? ""} placeholder="no limit" className="w-28" />
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : "Save budget"}</Button>
        {state.error && <span className="text-sm text-destructive">{state.error}</span>}
        {state.saved && !state.error && <span className="text-sm text-emerald-500">Saved.</span>}
      </div>
    </form>
  );
}

export function ProviderRowForm({ p }: { p: ProviderSettings }) {
  const [state, action, pending] = useActionState(updateProviderSettingsAction, { error: null, saved: false });
  return (
    <form action={action} className="flex flex-wrap items-end gap-x-5 gap-y-2 rounded-md bg-muted/30 p-3 text-sm">
      <input type="hidden" name="provider" value={p.provider} />
      <label className="flex items-center gap-1.5 self-center">
        <input type="checkbox" name="enabled" defaultChecked={p.enabled} className="h-4 w-4" />
        Enabled
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-xs text-muted-foreground">Daily call cap</span>
        <Input name="dailyCallLimit" type="number" min={0} defaultValue={p.dailyCallLimit?.toString() ?? ""}
          placeholder="No limit" className="h-8 w-24" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-xs text-muted-foreground">Monthly cap (cents)</span>
        <Input name="monthlyLimitCents" type="number" min={0} defaultValue={p.monthlyLimitCents?.toString() ?? ""}
          placeholder="No limit" className="h-8 w-28" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-xs text-muted-foreground">Priority</span>
        <Input name="priority" type="number" min={0} defaultValue={p.priority} className="h-8 w-16" />
      </label>
      <div className="flex items-center gap-2 self-center">
        <Button type="submit" size="sm" variant="outline" disabled={pending}>Save</Button>
        {state.error && <span className="text-destructive">{state.error}</span>}
        {state.saved && !state.error && <span className="text-emerald-500">Saved</span>}
      </div>
    </form>
  );
}

export function EnrichmentRunForm() {
  const [state, action, pending] = useActionState(
    runContactEnrichmentAction, { error: null, summary: null } as EnrichmentActionState,
  );
  return (
    <form action={action} className="space-y-3">
      <div className="flex items-center gap-2">
        <label className="w-40 text-sm text-muted-foreground">Companies this run</label>
        <Input name="companyLimit" type="number" min={1} max={20} defaultValue={5} className="w-24" />
      </div>
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Enriching…" : "Run contact enrichment"}
      </Button>
      {state.error && <p className="text-sm text-destructive">{state.error}</p>}
      {state.summary && <p className="text-sm text-emerald-500">{state.summary}</p>}
    </form>
  );
}
