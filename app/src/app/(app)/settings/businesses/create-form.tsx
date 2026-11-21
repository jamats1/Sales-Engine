"use client";

import { useActionState } from "react";
import { createBusinessAction } from "@/server/business-actions";
import { BUSINESS_MODELS } from "@/server/business-profile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function CreateBusinessForm() {
  const [state, formAction, pending] = useActionState(createBusinessAction, {
    error: null as string | null,
    warning: null as string | null | undefined,
  });
  return (
    <form action={formAction} className="grid gap-3 lg:grid-cols-2">
      <div className="space-y-1">
        <label htmlFor="biz-name" className="text-xs font-medium">Business name *</label>
        <Input id="biz-name" name="name" required minLength={2} placeholder="e.g. Pharma Distribution GmbH" />
      </div>
      <div className="space-y-1">
        <label htmlFor="biz-domain" className="text-xs font-medium">Website / domain</label>
        <Input id="biz-domain" name="domain" placeholder="example.com" />
      </div>
      <div className="space-y-1">
        <label htmlFor="biz-model" className="text-xs font-medium">Business model</label>
        <select
          id="biz-model"
          name="businessModel"
          className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
        >
          <option value="">— select —</option>
          {BUSINESS_MODELS.map((m) => (
            <option key={m} value={m}>{m.replace(/_/g, " ")}</option>
          ))}
        </select>
      </div>
      <div className="space-y-1">
        <label htmlFor="biz-description" className="text-xs font-medium">Short description</label>
        <Input id="biz-description" name="description" placeholder="What this business does" />
      </div>
      <div className="flex flex-col gap-1.5 lg:col-span-2">
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create business"}</Button>
          {state.error && <p className="text-sm text-red-600">{state.error}</p>}
        </div>
        {state.warning && <p className="text-sm text-amber-600">{state.warning}</p>}
      </div>
    </form>
  );
}
