"use client";

import { useActionState } from "react";
import { createIcpSegmentAction } from "@/server/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const FIELDS: { name: string; label: string; placeholder: string }[] = [
  { name: "name", label: "Segment name", placeholder: "e.g. East African medical importers" },
  { name: "description", label: "Description", placeholder: "Optional" },
  { name: "countries", label: "Countries (ISO codes)", placeholder: "KE, NG, ZA" },
  { name: "industries", label: "Industries", placeholder: "medical equipment, construction" },
  { name: "subIndustries", label: "Sub-industries", placeholder: "Optional" },
  { name: "companyTypes", label: "Company types", placeholder: "importer, distributor, contractor" },
  { name: "companySizes", label: "Company sizes", placeholder: "e.g. 50-200 employees" },
  { name: "buyerProfiles", label: "Buyer profiles", placeholder: "procurement manager, technical director" },
  { name: "productCategories", label: "Product categories", placeholder: "patient monitors, wheelchairs" },
  { name: "exclusionCriteria", label: "Exclusion criteria", placeholder: "e.g. consumer electronics" },
];

export function SegmentForm() {
  const [state, formAction, pending] = useActionState(createIcpSegmentAction, { error: null as string | null });

  return (
    <form action={formAction} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <div key={f.name}>
            <label htmlFor={`segment-${f.name}`} className="mb-1 block text-xs text-muted-foreground">{f.label}</label>
            <Input id={`segment-${f.name}`} name={f.name} placeholder={f.placeholder} required={f.name === "name"} />
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={pending}>{pending ? "Creating…" : "Create segment"}</Button>
        {state.error && <span className="text-sm text-destructive">{state.error}</span>}
        {!state.error && !pending && <span className="text-xs text-muted-foreground">New segments are active immediately.</span>}
      </div>
    </form>
  );
}
