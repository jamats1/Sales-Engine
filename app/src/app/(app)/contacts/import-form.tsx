"use client";

import { useActionState, useState } from "react";
import { importContactsCsvAction } from "@/server/actions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CheckCircle2, XCircle, Copy } from "lucide-react";

const initialState = { result: null, error: null } as Awaited<ReturnType<typeof importContactsCsvAction>>;

export function ContactImportForm() {
  const [state, formAction, pending] = useActionState(importContactsCsvAction, initialState);
  const [csvText, setCsvText] = useState("");
  const [fileName, setFileName] = useState("");

  return (
    <div className="space-y-3">
      <form action={formAction} className="flex flex-wrap items-center gap-3">
        <input
          type="file"
          accept=".csv,text/csv"
          className="block text-sm"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            setCsvText(await f.text());
            setFileName(f.name);
          }}
        />
        <input type="hidden" name="csvContent" value={csvText} />
        <input type="hidden" name="fileName" value={fileName} />
        <Button type="submit" size="sm" disabled={pending || !csvText}>
          {pending ? "Importing…" : "Import contacts"}
        </Button>
        {fileName && <span className="text-xs text-muted-foreground">{fileName} loaded</span>}
      </form>
      <p className="text-xs text-muted-foreground">
        Columns recognised automatically (any order, unrecognised columns ignored): <code>name</code>, <code>email</code>,{" "}
        <code>company</code>, <code>website</code>, <code>country</code>, <code>role</code>, <code>department</code>,{" "}
        <code>phone</code>, <code>profile_url</code>. Every row needs at least a name and a company. Imported contacts are
        added as <strong>pending</strong>, same as a contact added by hand — nothing is approved automatically.
      </p>

      {state.error && <p className="text-sm text-destructive">{state.error}</p>}

      {state.result && (
        <div className="rounded-md border p-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge variant="success" className="gap-1"><CheckCircle2 className="h-3 w-3" /> {state.result.created} created</Badge>
            <Badge variant="secondary">{state.result.duplicateSkipped} already existed (skipped)</Badge>
            {state.result.errors > 0 && (
              <Badge variant="destructive" className="gap-1"><XCircle className="h-3 w-3" /> {state.result.errors} row(s) had a problem</Badge>
            )}
            <span className="text-xs text-muted-foreground">{state.result.total} row(s) total</span>
          </div>
          {state.result.errors > 0 && (
            <div className="mt-2 max-h-48 overflow-y-auto">
              <table className="data-table">
                <thead><tr><th>Row</th><th>Name</th><th>Email</th><th>Company</th><th>Problem</th></tr></thead>
                <tbody>
                  {state.result.rows.filter((r) => r.outcome === "error").map((r) => (
                    <tr key={r.row}>
                      <td className="tabular-nums">{r.row}</td>
                      <td>{r.fullName ?? "—"}</td>
                      <td>{r.email ?? "—"}</td>
                      <td>{r.companyName ?? "—"}</td>
                      <td className="text-destructive">{r.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
                <Copy className="h-3 w-3" /> Fix these rows in your spreadsheet and re-upload just those — re-importing the
                whole file again is safe, already-imported rows are skipped as duplicates.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
