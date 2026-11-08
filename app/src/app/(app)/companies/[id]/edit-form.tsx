"use client";

import { useActionState } from "react";
import { updateCompanyAction } from "@/server/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

interface Initial {
  displayName: string;
  website: string | null;
  countryCode: string | null;
  industry: string | null;
  description: string | null;
  buyerType: string | null;
  buyingSignal: string | null;
}

export function CompanyEditForm({ companyId, initial }: { companyId: string; initial: Initial }) {
  const [state, formAction, pending] = useActionState(updateCompanyAction, { error: null as string | null });
  return (
    <form action={formAction} className="grid grid-cols-1 gap-2 md:grid-cols-2">
      <input type="hidden" name="companyId" value={companyId} />
      <div>
        <label className="mb-1 block text-xs text-muted-foreground">Name</label>
        <Input name="displayName" defaultValue={initial.displayName} required />
      </div>
      <div>
        <label className="mb-1 block text-xs text-muted-foreground">Website</label>
        <Input name="website" defaultValue={initial.website ?? ""} placeholder="https://…" />
      </div>
      <div>
        <label className="mb-1 block text-xs text-muted-foreground">Country (ISO alpha-2)</label>
        <Input name="countryCode" defaultValue={initial.countryCode ?? ""} maxLength={2} placeholder="ZA" />
      </div>
      <div>
        <label className="mb-1 block text-xs text-muted-foreground">Industry</label>
        <Input name="industry" defaultValue={initial.industry ?? ""} />
      </div>
      <div className="md:col-span-2">
        <label className="mb-1 block text-xs text-muted-foreground">Description</label>
        <Textarea name="description" defaultValue={initial.description ?? ""} rows={2} />
      </div>
      <div>
        <label className="mb-1 block text-xs text-muted-foreground">Buyer type</label>
        <Input name="buyerType" defaultValue={initial.buyerType ?? ""} />
      </div>
      <div>
        <label className="mb-1 block text-xs text-muted-foreground">Buying signal</label>
        <Input name="buyingSignal" defaultValue={initial.buyingSignal ?? ""} />
      </div>
      <div className="flex items-center gap-3 md:col-span-2">
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {pending ? "Saving…" : "Save changes"}
        </Button>
        {state.error && <span className="text-sm text-destructive">{state.error}</span>}
      </div>
    </form>
  );
}
