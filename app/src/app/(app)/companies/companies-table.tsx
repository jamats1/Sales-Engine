"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { CompanyListItem } from "@/server/db/types";
import { setCompanyStatusAction } from "@/server/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { countryName } from "@/lib/countries";

const STATUS_VARIANT: Record<string, "secondary" | "warning" | "success" | "destructive"> = {
  new: "secondary",
  needs_review: "warning",
  approved: "success",
  rejected: "destructive",
};

function ScorePill({ label, value }: { label: string; value: number | null }) {
  if (value == null) return <span className="text-xs text-muted-foreground">—</span>;
  const color = value >= 70 ? "bg-emerald-100 text-emerald-800" : value >= 40 ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600";
  return (
    <span title={label} className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${color}`}>
      {Math.round(value)}
    </span>
  );
}

export function CompaniesTable({ items }: { items: CompanyListItem[] }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, startTransition] = useTransition();

  function applyFilter(key: string, value: string) {
    const params = new URLSearchParams(sp.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    params.delete("page");
    router.push(`/companies?${params.toString()}`);
  }

  function toggleAll(checked: boolean) {
    setSelected(checked ? new Set(items.map((i) => i.id)) : new Set());
  }
  function toggle(id: string, checked: boolean) {
    const next = new Set(selected);
    if (checked) next.add(id);
    else next.delete(id);
    setSelected(next);
  }

  function bulk(status: "approved" | "rejected" | "needs_review") {
    startTransition(async () => {
      const fd = new FormData();
      fd.set("status", status);
      for (const id of selected) fd.append("companyIds", id);
      await setCompanyStatusAction(fd);
      setSelected(new Set());
    });
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        <Input
          placeholder="Search name, domain, description…"
          defaultValue={sp.get("q") ?? ""}
          className="w-64"
          onKeyDown={(e) => {
            if (e.key === "Enter") applyFilter("q", (e.target as HTMLInputElement).value);
          }}
        />
        <Select value={sp.get("status") ?? ""} onChange={(e) => applyFilter("status", e.target.value)} className="w-40">
          <option value="">All statuses</option>
          <option value="new">New</option>
          <option value="needs_review">Needs review</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
        </Select>
        <Input
          placeholder="Country (ISO, e.g. ZA)"
          defaultValue={sp.get("country") ?? ""}
          className="w-36"
          onKeyDown={(e) => {
            if (e.key === "Enter") applyFilter("country", (e.target as HTMLInputElement).value.toUpperCase());
          }}
        />
        <Input
          placeholder="Industry contains…"
          defaultValue={sp.get("industry") ?? ""}
          className="w-44"
          onKeyDown={(e) => {
            if (e.key === "Enter") applyFilter("industry", (e.target as HTMLInputElement).value);
          }}
        />
        <span className="ml-auto text-xs text-muted-foreground">Press Enter in a field to filter</span>
      </div>

      {selected.size > 0 && (
        <div className="flex items-center gap-2 border-b bg-accent/50 p-2 text-sm">
          <span className="font-medium">{selected.size} selected</span>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => bulk("approved")}>Approve</Button>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => bulk("needs_review")}>Needs review</Button>
          <Button size="sm" variant="destructive" disabled={pending} onClick={() => bulk("rejected")}>Reject</Button>
        </div>
      )}

      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th className="p-3 w-8">
              <input
                type="checkbox"
                checked={selected.size === items.length && items.length > 0}
                onChange={(e) => toggleAll(e.target.checked)}
              />
            </th>
            <th className="font-medium">Company</th>
            <th className="font-medium">Country</th>
            <th className="font-medium">Industry</th>
            <th className="font-medium">Fit</th>
            <th className="font-medium">Conf.</th>
            <th className="font-medium">Status</th>
            <th className="font-medium">Flags</th>
          </tr>
        </thead>
        <tbody>
          {items.map((c) => (
            <tr key={c.id} className="border-b last:border-0 hover:bg-accent/40">
              <td className="p-3">
                <input
                  type="checkbox"
                  checked={selected.has(c.id)}
                  onChange={(e) => toggle(c.id, e.target.checked)}
                />
              </td>
              <td className="py-2 pr-3">
                <Link href={`/companies/${c.id}`} className="font-medium text-primary hover:underline">
                  {c.displayName}
                </Link>
                {c.website && (
                  <div className="text-xs text-muted-foreground">
                    <a href={c.website} target="_blank" rel="noreferrer" className="hover:underline">
                      {c.normalizedDomain}
                    </a>
                  </div>
                )}
              </td>
              <td>{c.countryCode ? `${c.countryCode} · ${countryName(c.countryCode)}` : "—"}</td>
              <td className="max-w-40 truncate">{c.industry ?? "—"}</td>
              <td><ScorePill label="Fit score 0–100" value={c.fitScore} /></td>
              <td><ScorePill label="Confidence 0–100" value={c.confidence} /></td>
              <td><Badge variant={STATUS_VARIANT[c.brandStatus] ?? "secondary"}>{c.brandStatus.replace("_", " ")}</Badge></td>
              <td className="max-w-32">
                {c.flags.length > 0 && (
                  <span className="text-xs text-amber-700" title={c.flags.join(", ")}>
                    {c.flags.length} flag{c.flags.length > 1 ? "s" : ""}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
