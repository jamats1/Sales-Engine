"use client";

import * as Popover from "@radix-ui/react-popover";
import { Info, Mail, Globe, MapPin, Briefcase, Radio } from "lucide-react";

type ContactBrief = {
  email: string | null; fullName: string | null; title: string | null;
  companyName: string | null; industry: string | null; country: string | null; website: string | null;
} | null;

/** Detailed CRM fields, tucked behind a toggle so the conversation keeps the
 * majority of the screen — per the brief, and per the reference screenshot's
 * "Lead data" link rather than an always-visible sidebar. */
export function LeadDataToggle({ contact, campaignName }: { contact: ContactBrief; campaignName: string | null }) {
  const rows: { icon: typeof Mail; label: string; value: string }[] = [];
  if (contact?.email) rows.push({ icon: Mail, label: "Email", value: contact.email });
  if (contact?.companyName) rows.push({ icon: Briefcase, label: "Company", value: contact.companyName });
  if (contact?.industry) rows.push({ icon: Briefcase, label: "Industry", value: contact.industry });
  if (contact?.country) rows.push({ icon: MapPin, label: "Country", value: contact.country });
  if (contact?.website) rows.push({ icon: Globe, label: "Website", value: contact.website });
  if (campaignName) rows.push({ icon: Radio, label: "Campaign", value: campaignName });

  if (rows.length === 0) return null;

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button type="button" className="flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[12px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground">
          <Info className="h-3.5 w-3.5" /> Lead data
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content side="bottom" align="end" sideOffset={8} collisionPadding={12}
          className="z-50 w-72 rounded-md border bg-card p-3 shadow-lg outline-none">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground/70">Lead data</div>
          <div className="space-y-2">
            {rows.map((r) => (
              <div key={r.label} className="flex items-start gap-2 text-[13px]">
                <r.icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <div className="text-[10.5px] text-muted-foreground/70">{r.label}</div>
                  <div className="truncate">{r.value}</div>
                </div>
              </div>
            ))}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
