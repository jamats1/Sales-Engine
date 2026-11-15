"use client";

import { useRouter } from "next/navigation";

/** Campaign dropdown that navigates immediately on selection — no extra
 * submit step, consistent with the workspace switcher fix. */
export function CampaignFilter({
  basePath, campaigns, value, status, q,
}: {
  basePath: string; campaigns: { id: string; name: string }[];
  value: string; status: string; q: string;
}) {
  const router = useRouter();
  return (
    <select
      value={value}
      onChange={(e) => {
        const params = new URLSearchParams();
        if (status) params.set("status", status);
        if (q) params.set("q", q);
        if (e.target.value) params.set("campaignId", e.target.value);
        router.push(`${basePath}${params.toString() ? `?${params.toString()}` : ""}`);
      }}
      className="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2 text-[12.5px]"
    >
      <option value="">All campaigns</option>
      {campaigns.map((c) => (
        <option key={c.id} value={c.id}>{c.name}</option>
      ))}
    </select>
  );
}
