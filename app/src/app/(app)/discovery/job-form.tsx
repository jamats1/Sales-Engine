"use client";

import { useActionState, useState } from "react";
import { createDiscoveryJobAction } from "@/server/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

interface ProviderInfo {
  name: string;
  label: string;
  configured: boolean;
  setupHint: string | null;
}

export function JobForm({ providers, canCreate }: { providers: ProviderInfo[]; canCreate: boolean }) {
  const [state, formAction, pending] = useActionState(createDiscoveryJobAction, {
    error: null as string | null,
    jobId: null as string | null,
  });
  const [provider, setProvider] = useState("csv");
  const [csvText, setCsvText] = useState<string>("");
  const [csvFileName, setCsvFileName] = useState<string>("");

  const selected = providers.find((p) => p.name === provider);

  return (
    <form action={formAction} className="space-y-3">
      <div>
        <label className="mb-1 block text-sm font-medium">Source provider</label>
        <Select name="provider" value={provider} onChange={(e) => setProvider(e.target.value)}>
          {providers.map((p) => (
            <option key={p.name} value={p.name}>
              {p.label}
              {p.configured ? "" : " (setup required)"}
            </option>
          ))}
        </Select>
        {selected && !selected.configured && (
          <p className="mt-1 rounded-md bg-amber-50 p-2 text-xs text-amber-800">
            Setup required: {selected.setupHint}
          </p>
        )}
      </div>

      <div>
        <label className="mb-1 block text-sm font-medium">Geography</label>
        <Input name="geography" placeholder="worldwide  |  ZA,NG,KE  |  GB,IE" defaultValue="worldwide" required />
        <p className="mt-1 text-xs text-muted-foreground">“worldwide” or comma-separated ISO country codes.</p>
      </div>

      <div>
        <label className="mb-1 block text-sm font-medium">Niche</label>
        <Input name="niche" placeholder="e.g. laboratory equipment, homeware retail" />
      </div>

      <div>
        <label className="mb-1 block text-sm font-medium">Buyer type</label>
        <Input name="buyerType" placeholder="e.g. technical distributor, retail chain" />
      </div>

      <div>
        <label className="mb-1 block text-sm font-medium">Target count</label>
        <Input name="requestedCount" type="number" min={1} max={500} defaultValue={25} />
      </div>

      {provider === "csv" && (
        <div>
          <label className="mb-1 block text-sm font-medium">CSV file</label>
          <input
            type="file"
            accept=".csv,text/csv"
            className="block w-full text-sm"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setCsvText(await f.text());
              setCsvFileName(f.name);
            }}
          />
          {csvFileName && <p className="mt-1 text-xs text-muted-foreground">{csvFileName} loaded</p>}
          <input type="hidden" name="csvContent" value={csvText} />
          <input type="hidden" name="csvFileName" value={csvFileName} />
        </div>
      )}

      {state.error && <p className="text-sm text-destructive">{state.error}</p>}
      {state.jobId && (
        <p className="rounded-md bg-emerald-50 p-2 text-sm text-emerald-800">
          Job queued ({state.jobId.slice(0, 8)}…). Click “Run next job now” above to process it immediately,
          or run <code>npm run worker</code> for continuous processing.
        </p>
      )}
      <Button type="submit" disabled={pending || !canCreate}>
        {pending ? "Queuing…" : "Queue discovery job"}
      </Button>
      {!canCreate && <p className="text-xs text-muted-foreground">Your role is read-only for discovery.</p>}
    </form>
  );
}
