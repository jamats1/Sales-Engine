"use client";

import { useActionState } from "react";
import { testAiProviderAction, type AiTestState } from "@/server/actions";
import { Button } from "@/components/ui/button";

export function AiTestForm() {
  const [state, action, pending] = useActionState(testAiProviderAction, { error: null, result: null } as AiTestState);
  return (
    <form action={action} className="space-y-1.5">
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        {pending ? "Testing…" : "Test connection"}
      </Button>
      {state.error && <p className="text-xs text-destructive">{state.error}</p>}
      {state.result && <p className="text-xs text-emerald-500">{state.result}</p>}
    </form>
  );
}
