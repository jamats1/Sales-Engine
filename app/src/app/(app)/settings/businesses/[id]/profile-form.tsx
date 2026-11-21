"use client";

import { useActionState } from "react";
import { updateBusinessBasicsAction, updateBusinessProfileAction } from "@/server/business-actions";
import { BUSINESS_MODELS, type BusinessProfile } from "@/server/business-profile";
import type { Brand } from "@/server/db/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const LISTS: { key: keyof BusinessProfile; label: string; placeholder?: string }[] = [
  { key: "products", label: "Products", placeholder: "one per line" },
  { key: "services", label: "Services", placeholder: "one per line" },
  { key: "targetCountries", label: "Target countries / markets" },
  { key: "targetMarkets", label: "Target market segments" },
  { key: "targetCustomerCategories", label: "Target customer categories" },
  { key: "idealCustomerProfiles", label: "Ideal customer profiles (ICP)" },
  { key: "buyerPersonas", label: "Buyer personas" },
  { key: "industries", label: "Industries" },
  { key: "preferredManufacturers", label: "Preferred manufacturers" },
  { key: "preferredSuppliers", label: "Preferred suppliers" },
  { key: "competitors", label: "Competitors" },
  { key: "excludedMarkets", label: "Excluded markets" },
  { key: "excludedSectors", label: "Excluded sectors" },
];

function lines(value: unknown): string {
  return Array.isArray(value) ? value.join("\n") : "";
}

export function BusinessProfileForm({ brand }: { brand: Brand }) {
  const p = brand.businessProfile ?? ({} as BusinessProfile);
  const [profileState, profileAction, profilePending] = useActionState(
    updateBusinessProfileAction,
    { error: null as string | null },
  );
  const [basicsState, basicsAction, basicsPending] = useActionState(
    updateBusinessBasicsAction,
    { error: null as string | null },
  );

  return (
    <div className="space-y-6">
      <form action={basicsAction} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="brandId" value={brand.id} />
        <div className="min-w-56 flex-1 space-y-1">
          <label htmlFor="basics-name" className="text-xs font-medium">Business name</label>
          <Input id="basics-name" name="name" defaultValue={brand.name} required minLength={2} />
        </div>
        <div className="min-w-56 flex-1 space-y-1">
          <label htmlFor="basics-domain" className="text-xs font-medium">Domain</label>
          <Input id="basics-domain" name="domain" defaultValue={brand.domain ?? ""} />
        </div>
        <Button type="submit" variant="outline" disabled={basicsPending}>
          {basicsPending ? "Saving…" : "Save basics"}
        </Button>
        {basicsState.error && <p className="text-sm text-red-600">{basicsState.error}</p>}
      </form>

      <form action={profileAction} className="grid gap-3 lg:grid-cols-3">
        <input type="hidden" name="brandId" value={brand.id} />
        <div className="space-y-1">
          <label htmlFor="profile-businessModel" className="text-xs font-medium">Business model</label>
          <select
            id="profile-businessModel"
            name="businessModel"
            defaultValue={p.businessModel ?? ""}
            className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
          >
            <option value="">— select —</option>
            {BUSINESS_MODELS.map((m) => (
              <option key={m} value={m}>{m.replace(/_/g, " ")}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1 lg:col-span-2">
          <label htmlFor="profile-logoUrl" className="text-xs font-medium">Logo URL</label>
          <Input id="profile-logoUrl" name="logoUrl" defaultValue={p.logoUrl ?? ""} placeholder="https://…" />
        </div>
        <div className="space-y-1 lg:col-span-3">
          <label htmlFor="profile-description" className="text-xs font-medium">Business description</label>
          <textarea id="profile-description" name="description" defaultValue={p.description ?? ""} rows={2}
            className="w-full rounded-md border border-input bg-background px-2 py-1 text-sm" />
        </div>

        {LISTS.map(({ key, label, placeholder }) => {
          // Industries/Buyer personas now also drive real scoring
          // (targetConfig.industries/.buyerTypes) - saving this form
          // always resubmits every field's current value, so if
          // business_profile has never been filled in (true for both
          // real businesses today) this MUST default from the real,
          // already-populated targetConfig data, not blank. Otherwise
          // the first save on this page would silently wipe out real,
          // hand-tuned targeting data just by submitting the form.
          const fallback = key === "industries" ? brand.targetConfig.industries
            : key === "buyerPersonas" ? brand.targetConfig.buyerTypes
            : undefined;
          const value = Array.isArray(p[key]) && (p[key] as unknown[]).length > 0 ? p[key] : fallback;
          return (
            <div key={key} className="space-y-1">
              <label htmlFor={`profile-${key}`} className="text-xs font-medium">
                {label}
                {(key === "industries" || key === "buyerPersonas") && (
                  <span className="ml-1.5 font-normal text-muted-foreground">(also used for scoring)</span>
                )}
              </label>
              <textarea id={`profile-${key}`} name={key} defaultValue={lines(value)} rows={3} placeholder={placeholder}
                className="w-full rounded-md border border-input bg-background px-2 py-1 text-sm" />
            </div>
          );
        })}

        {(
          [
            ["productSpecifications", "Product specifications"],
            ["regulatoryNotes", "Regulatory / certification considerations"],
            ["commercialObjectives", "Commercial objectives"],
          ] as const
        ).map(([key, label]) => (
          <div key={key} className="space-y-1 lg:col-span-3">
            <label htmlFor={`profile-${key}`} className="text-xs font-medium">{label}</label>
            <textarea id={`profile-${key}`} name={key} defaultValue={(p[key] as string | undefined) ?? ""} rows={2}
              className="w-full rounded-md border border-input bg-background px-2 py-1 text-sm" />
          </div>
        ))}

        <div className="space-y-1 lg:col-span-3 border-t pt-4">
          <div className="text-sm font-medium">Scoring &amp; matching</div>
          <p className="text-xs text-muted-foreground">
            This is the data that actually drives a company&apos;s fit score, together with Industries and
            Buyer personas above. One per line. Keywords can be broader than the lists above on purpose —
            e.g. &quot;mine&quot; or &quot;borehole&quot; catch mentions the plain industry name would miss.
          </p>
        </div>
        {(
          [
            ["scoringCountries", "Target country codes", "ISO 2-letter, e.g. GB"],
            ["scoringIndustryKeywords", "Industry keywords", "broader than Industries above"],
            ["scoringBuyerKeywords", "Buyer keywords", "broader than Buyer personas above"],
            ["scoringSignalKeywords", "Buying-signal keywords", undefined],
            ["scoringNegativeKeywords", "Excluded / off-target keywords", "caps the score, never a hard block"],
          ] as const
        ).map(([name, label, placeholder]) => (
          <div key={name} className="space-y-1">
            <label htmlFor={`profile-${name}`} className="text-xs font-medium">{label}</label>
            <textarea
              id={`profile-${name}`} name={name} rows={4} placeholder={placeholder}
              defaultValue={
                name === "scoringCountries" ? (brand.targetConfig.defaultCountries ?? []).join("\n")
                : name === "scoringIndustryKeywords" ? (brand.targetConfig.industryKeywords ?? []).join("\n")
                : name === "scoringBuyerKeywords" ? (brand.targetConfig.buyerKeywords ?? []).join("\n")
                : name === "scoringSignalKeywords" ? (brand.targetConfig.signalKeywords ?? []).join("\n")
                : (brand.targetConfig.negativeKeywords ?? []).join("\n")
              }
              className="w-full rounded-md border border-input bg-background px-2 py-1 text-sm"
            />
          </div>
        ))}

        <div className="flex items-center gap-3 lg:col-span-3">
          <Button type="submit" disabled={profilePending}>
            {profilePending ? "Saving…" : "Save business profile"}
          </Button>
          {profileState.error && <p className="text-sm text-red-600">{profileState.error}</p>}
          {!profileState.error && profileState && <p className="text-sm text-emerald-500">Saved.</p>}
        </div>
      </form>
    </div>
  );
}
