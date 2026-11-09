"use client";

import { useActionState } from "react";
import { createContactAction } from "@/server/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function ContactForm({ companies }: { companies: { id: string; name: string }[] }) {
  const [state, formAction, pending] = useActionState(createContactAction, { error: null as string | null });

  return (
    <form action={formAction} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">Company *</label>
          <select name="companyId" required className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
            <option value="">Select company…</option>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">Full name *</label>
          <Input name="fullName" required placeholder="e.g. Amina Korir" />
        </div>
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">Role</label>
          <Input name="role" placeholder="e.g. Procurement Manager" />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">Department</label>
          <Input name="department" placeholder="e.g. Procurement" />
        </div>
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">Business email</label>
          <Input name="email" type="email" placeholder="Optional — stays 'found' until verified" />
        </div>
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">Professional profile URL</label>
          <Input name="profileUrl" type="url" placeholder="https://linkedin.com/in/…" />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">Source URL *</label>
          <Input name="sourceUrl" type="url" required placeholder="Where this contact was found" />
        </div>
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">Influence</label>
          <Input name="influence" placeholder="e.g. decision-maker, evaluator" />
        </div>
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">Confidence</label>
          <select name="confidence" className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
            <option value="">Unrated</option>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={pending}>{pending ? "Adding…" : "Add to review queue"}</Button>
        {state.error && <span className="text-sm text-destructive">{state.error}</span>}
        {!state.error && !pending && (
          <span className="text-xs text-muted-foreground">Contacts are added as pending and require human approval.</span>
        )}
      </div>
    </form>
  );
}
