"use client";

import { useActionState, useTransition } from "react";
import { addDomainAction, verifyDomainAction } from "@/server/email-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function AddDomainForm() {
  const [state, formAction, pending] = useActionState(async (_p: { error: string | null }, formData: FormData) => addDomainAction(formData), { error: null as string | null });
  return (
    <form action={formAction} className="flex items-end gap-2">
      <div className="flex-1 space-y-1">
        <label className="field-label">Add sending domain</label>
        <Input name="domain" required placeholder="yourcompany.com" />
      </div>
      <Button type="submit" variant="outline" disabled={pending}>{pending ? "Adding…" : "Add domain"}</Button>
      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
    </form>
  );
}

export function VerifyDomainButton({ domainId }: { domainId: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline" size="sm" disabled={pending}
      onClick={() => start(async () => { await verifyDomainAction(domainId); })}
    >{pending ? "Checking…" : "Verify DNS"}</Button>
  );
}
