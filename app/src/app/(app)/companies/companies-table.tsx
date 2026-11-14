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
import { countryName, countryFlag } from "@/lib/countries";
import { CompanyLogo } from "@/components/company-logo";
import {
  Search, TriangleAlert, ArrowUpDown, Filter, X, Check, XCircle, AlertTriangle, CheckCircle2,
} from "lucide-react";

const STATUS_VARIANT: Record<string, "secondary" | "warning" | "success" | "destructive"> = {
  new: "secondary",
  needs_review: "warning",
  approved: "success",
  rejected: "destructive",
};

function ScorePill({ label, value }: { label: string; value: number | null }) {
  if (value == null) return <span className="text-xs text-muted-foreground/50">—</span>;
  const color = value >= 70
    ? "bg-emerald-500/20 text-emerald-600 dark:text-emerald-400"
    : value >= 40
      ? "bg-amber-500/20 text-amber-600 dark:text-amber-400"
      : "bg-secondary/60 text-muted-foreground";
  return (
    <span
      title={label}
      className={`inline-flex h-5 items-center justify-center rounded-full px-2 text-[11px] font-semibold tabular-nums ${color}`}
    >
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

  const activeSort = sp.get("sort") ?? "updated";
  const activeDir = sp.get("dir") === "asc" ? "asc" : "desc";

  /** Clicking the already-active column flips direction; clicking a
   * different one switches to it, defaulting to descending (most relevant
   * — highest fit/confidence, most recently updated — first). */
  function applySort(key: string) {
    const params = new URLSearchParams(sp.toString());
    params.set("sort", key);
    params.set("dir", activeSort === key && activeDir === "desc" ? "asc" : "desc");
    params.delete("page");
    router.push(`/companies?${params.toString()}`);
  }

  function SortableHeader({ label, sortKey }: { label: string; sortKey: string }) {
    const isActive = activeSort === sortKey;
    return (
      <th>
        <button
          type="button"
          onClick={() => applySort(sortKey)}
          className={`inline-flex items-center gap-1 text-left transition-colors ${isActive ? "text-foreground" : "text-muted-foreground hover:text-foreground"}`}
        >
          {label}
          <ArrowUpDown className={`h-3 w-3 ${isActive ? "opacity-100" : "opacity-40"} ${isActive && activeDir === "asc" ? "rotate-180" : ""}`} />
        </button>
      </th>
    );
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
      {/* Filter toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b bg-card/50 px-3 py-2.5">
        <Filter className="h-3.5 w-3.5 text-muted-foreground/60" aria-hidden="true" />
        <div className="relative w-64">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground/60" />
          <Input
            placeholder="Search name, domain, description…"
            defaultValue={sp.get("q") ?? ""}
            className="h-8 pl-8 text-sm"
            onKeyDown={(e) => {
              if (e.key === "Enter") applyFilter("q", (e.target as HTMLInputElement).value);
            }}
          />
        </div>
        <Select value={sp.get("status") ?? ""} onChange={(e) => applyFilter("status", e.target.value)} className="h-8 w-40 text-sm">
          <option value="">All statuses</option>
          <option value="new">New</option>
          <option value="needs_review">Needs review</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
        </Select>
        <Input
          placeholder="Country (ISO, e.g. ZA)"
          defaultValue={sp.get("country") ?? ""}
          className="h-8 w-36 text-sm"
          onKeyDown={(e) => {
            if (e.key === "Enter") applyFilter("country", (e.target as HTMLInputElement).value.toUpperCase());
          }}
        />
        <Input
          placeholder="Industry contains…"
          defaultValue={sp.get("industry") ?? ""}
          className="h-8 w-44 text-sm"
          onKeyDown={(e) => {
            if (e.key === "Enter") applyFilter("industry", (e.target as HTMLInputElement).value);
          }}
        />
        {(sp.get("q") || sp.get("status") || sp.get("country") || sp.get("industry")) && (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => {
              router.push("/companies");
            }}
          >
            <X className="mr-1 h-3 w-3" /> Clear filters
          </Button>
        )}
        <span className="ml-auto text-[11px] text-muted-foreground/60">Press Enter in a field to filter</span>
      </div>

      {selected.size > 0 && (
        <div className="flex items-center gap-2 border-b bg-primary/5 px-3 py-2 text-sm">
          <span className="flex items-center gap-1.5 text-xs font-medium text-primary">
            <Check className="h-3.5 w-3.5" />
            {selected.size} selected
          </span>
          <Button size="sm" variant="outline" className="h-7 text-xs" disabled={pending} onClick={() => bulk("approved")}>
            <CheckCircle2 className="mr-1 h-3 w-3 text-emerald-500" /> Approve
          </Button>
          <Button size="sm" variant="outline" className="h-7 text-xs" disabled={pending} onClick={() => bulk("needs_review")}>
            <AlertTriangle className="mr-1 h-3 w-3 text-amber-500" /> Needs review
          </Button>
          <Button size="sm" variant="destructive" className="h-7 text-xs" disabled={pending} onClick={() => bulk("rejected")}>
            <XCircle className="mr-1 h-3 w-3" /> Reject
          </Button>
        </div>
      )}

      <div className="overflow-x-auto">
      <table className="data-table">
        <thead>
          <tr>
            <th className="w-8 pl-2">
              <input
                type="checkbox"
                checked={selected.size === items.length && items.length > 0}
                onChange={(e) => toggleAll(e.target.checked)}
              />
            </th>
            <SortableHeader label="Company" sortKey="name" />
            <SortableHeader label="Country" sortKey="country" />
            <th>Industry</th>
            <SortableHeader label="Fit" sortKey="fit" />
            <SortableHeader label="Conf." sortKey="confidence" />
            <th>Status</th>
            <th>Flags</th>
          </tr>
        </thead>
        <tbody>
          {items.map((c) => (
            <tr key={c.id}>
              <td className="pl-2">
                <input
                  type="checkbox"
                  checked={selected.has(c.id)}
                  onChange={(e) => toggle(c.id, e.target.checked)}
                />
              </td>
              <td>
                <div className="flex items-center gap-3">
                  <CompanyLogo name={c.displayName} domain={c.normalizedDomain} size="sm" />
                  <div className="min-w-0">
                    <Link href={`/companies/${c.id}`} className="block truncate font-medium text-sm hover:text-primary hover:underline transition-colors">
                      {c.displayName}
                    </Link>
                    {c.website ? (
                      <a href={c.website} target="_blank" rel="noreferrer" className="block truncate text-[11px] text-muted-foreground hover:text-primary transition-colors">
                        {c.normalizedDomain || c.website}
                      </a>
                    ) : (
                      c.normalizedDomain && <span className="block truncate text-[11px] text-muted-foreground">{c.normalizedDomain}</span>
                    )}
                  </div>
                </div>
              </td>
              <td className="whitespace-nowrap">
                {c.countryCode ? (
                  <span className="flex items-center gap-1.5">
                    <span aria-hidden="true" className="text-sm leading-none">{countryFlag(c.countryCode)}</span>
                    <span className="text-xs">{countryName(c.countryCode)}</span>
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">—</span>
                )}
              </td>
              <td className="max-w-40 truncate text-xs">{c.industry ?? "—"}</td>
              <td><ScorePill label="Fit score 0–100" value={c.fitScore} /></td>
              <td><ScorePill label="Confidence 0–100" value={c.confidence} /></td>
              <td><Badge variant={STATUS_VARIANT[c.brandStatus] ?? "secondary"}>{c.brandStatus.replace("_", " ")}</Badge></td>
              <td>
                {c.flags.length > 0 ? (
                  <span
                    className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400"
                    title={c.flags.join(", ")}
                  >
                    <AlertTriangle className="h-3 w-3" />
                    {c.flags.length}
                  </span>
                ) : (
                  <span className="text-muted-foreground/30">—</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}
