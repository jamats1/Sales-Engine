"use client";

import { useActionState } from "react";
import {
  runTenderDiscoveryAction, runGdeltMonitorAction, type EnrichmentActionState,
} from "@/server/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function TenderDiscoveryForm() {
  const [state, action, pending] = useActionState<EnrichmentActionState, FormData>(
    runTenderDiscoveryAction, { error: null, summary: null },
  );
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <label className="text-sm text-muted-foreground" htmlFor="maxRecords">Max records / portal</label>
      <Input id="maxRecords" name="maxRecords" type="number" defaultValue={100} min={10} max={500} className="h-9 w-24" />
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Fetching portals…" : "Run tender discovery"}
      </Button>
      {state.summary && <span className="text-xs text-green-700">{state.summary}</span>}
      {state.error && <span className="text-xs text-red-600">{state.error}</span>}
    </form>
  );
}

export function GdeltMonitorForm() {
  const [state, action, pending] = useActionState<EnrichmentActionState, FormData>(
    runGdeltMonitorAction, { error: null, summary: null },
  );
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <label className="text-sm text-muted-foreground" htmlFor="companyLimit">Companies to monitor</label>
      <Input id="companyLimit" name="companyLimit" type="number" defaultValue={10} min={1} max={50} className="h-9 w-24" />
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        {pending ? "Monitoring GDELT…" : "Run GDELT signal monitor"}
      </Button>
      {state.summary && <span className="text-xs text-green-700">{state.summary}</span>}
      {state.error && <span className="text-xs text-red-600">{state.error}</span>}
    </form>
  );
}
