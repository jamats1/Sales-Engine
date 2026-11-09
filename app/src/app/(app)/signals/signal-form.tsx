"use client";

import { useActionState } from "react";
import { createSignalAction } from "@/server/actions";
import { SIGNAL_CATEGORIES } from "@/server/db/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export function SignalForm({ companies }: { companies: { id: string; name: string }[] }) {
  const [state, formAction, pending] = useActionState(createSignalAction, {
    error: null as string | null, created: false,
  });

  return (
    <form action={formAction} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">Company *</label>
          <select name="companyId" required className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
            <option value="">Select company…</option>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">Category *</label>
          <select name="category" required className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
            <option value="">Select category…</option>
            {SIGNAL_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c.replace(/_/g, " ")}</option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label className="mb-1 block text-xs text-muted-foreground">Description *</label>
        <Textarea name="description" required placeholder="What happened, where, and why it is commercially relevant." />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">Source URL *</label>
          <Input name="sourceUrl" type="url" required placeholder="https://…" />
        </div>
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">Published at</label>
          <Input name="publishedAt" type="date" />
        </div>
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">Expires at</label>
          <Input name="expiresAt" type="date" />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">Confidence</label>
          <select name="confidence" className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
            <option value="">Unrated</option>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">Commercial relevance</label>
          <Input name="commercialRelevance" placeholder="Optional" />
        </div>
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">Recommended action</label>
          <Input name="recommendedAction" placeholder="Optional" />
        </div>
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : "Record signal"}</Button>
        {state.error && <span className="text-sm text-destructive">{state.error}</span>}
        {state.created && !state.error && <span className="text-sm text-green-700">Signal recorded.</span>}
      </div>
    </form>
  );
}
