"use client";

import { useActionState, useTransition } from "react";
import { addSuppressionAction, removeSuppressionAction } from "@/server/email-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function AddSuppressionForm() {
  const [state, formAction, pending] = useActionState(
    async (_p: { error: string | null }, fd: FormData) => addSuppressionAction(fd),
    { error: null as string | null },
  );
  return (
    <form action={formAction} className="flex flex-wrap items-end gap-2">
      <div className="min-w-64 flex-1 space-y-1">
        <label className="field-label">Email address</label>
        <Input name="email" type="email" required placeholder="person@example.com" />
      </div>
      <div className="space-y-1">
        <label className="field-label">Reason</label>
        <select name="reason" className="h-9 rounded-md border border-input bg-background px-2 text-sm">
          <option value="manual">Manual block</option>
          <option value="unsubscribe">Unsubscribe</option>
          <option value="hard_bounce">Hard bounce</option>
          <option value="complaint">Complaint</option>
          <option value="invalid">Invalid address</option>
        </select>
      </div>
      <Button type="submit" variant="outline" disabled={pending}>{pending ? "Adding…" : "Suppress"}</Button>
      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
    </form>
  );
}

export function RemoveSuppressionButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <Button variant="ghost" size="sm" disabled={pending}
      onClick={() => {
        if (confirm("Remove this address from the suppression list? It may receive campaigns again.")) {
          start(async () => { await removeSuppressionAction(id); });
        }
      }}>
      Remove
    </Button>
  );
}
