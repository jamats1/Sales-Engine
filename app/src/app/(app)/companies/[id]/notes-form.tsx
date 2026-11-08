"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export function NotesForm({
  companyId,
  initialNotes,
  saveAction,
}: {
  companyId: string;
  initialNotes: string;
  saveAction: (formData: FormData) => Promise<void>;
}) {
  const [notes, setNotes] = useState(initialNotes);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  return (
    <div className="space-y-2">
      <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="Observations, next steps…" />
      <div className="flex items-center gap-3">
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const fd = new FormData();
              fd.set("companyId", companyId);
              fd.set("notes", notes);
              await saveAction(fd);
              setSaved(true);
              setTimeout(() => setSaved(false), 2000);
            })
          }
        >
          {pending ? "Saving…" : "Save note"}
        </Button>
        {saved && <span className="text-sm text-emerald-700">Saved</span>}
      </div>
    </div>
  );
}
