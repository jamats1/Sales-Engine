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
    updateBusinessProfileAction.bind(null, brand.id),
    { error: null as string | null },
  );
  const [basicsState, basicsAction, basicsPending] = useActionState(
    updateBusinessBasicsAction.bind(null, brand.id),
    { error: null as string | null },
  );

  return (
    <div className="space-y-6">
      <form action={basicsAction} className="flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1 space-y-1">
          <label className="text-xs font-medium">Business name</label>
          <Input name="name" defaultValue={brand.name} required minLength={2} />
        </div>
        <div className="min-w-56 flex-1 space-y-1">
          <label className="text-xs font-medium">Domain</label>
          <Input name="domain" defaultValue={brand.domain ?? ""} />
        </div>
        <Button type="submit" variant="outline" disabled={basicsPending}>
          {basicsPending ? "Saving…" : "Save basics"}
        </Button>
        {basicsState.error && <p className="text-sm text-red-600">{basicsState.error}</p>}
      </form>

      <form action={profileAction} className="grid gap-3 lg:grid-cols-3">
        <div className="space-y-1">
          <label className="text-xs font-medium">Business model</label>
          <select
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
          <label className="text-xs font-medium">Logo URL</label>
          <Input name="logoUrl" defaultValue={p.logoUrl ?? ""} placeholder="https://…" />
        </div>
        <div className="space-y-1 lg:col-span-3">
          <label className="text-xs font-medium">Business description</label>
          <textarea name="description" defaultValue={p.description ?? ""} rows={2}
            className="w-full rounded-md border border-input bg-background px-2 py-1 text-sm" />
        </div>

        {LISTS.map(({ key, label, placeholder }) => (
          <div key={key} className="space-y-1">
            <label className="text-xs font-medium">{label}</label>
            <textarea name={key} defaultValue={lines(p[key])} rows={3} placeholder={placeholder}
              className="w-full rounded-md border border-input bg-background px-2 py-1 text-sm" />
          </div>
        ))}

        {(
          [
            ["productSpecifications", "Product specifications"],
            ["regulatoryNotes", "Regulatory / certification considerations"],
            ["commercialObjectives", "Commercial objectives"],
          ] as const
        ).map(([key, label]) => (
          <div key={key} className="space-y-1 lg:col-span-3">
            <label className="text-xs font-medium">{label}</label>
            <textarea name={key} defaultValue={(p[key] as string | undefined) ?? ""} rows={2}
              className="w-full rounded-md border border-input bg-background px-2 py-1 text-sm" />
          </div>
        ))}

        <div className="flex items-center gap-3 lg:col-span-3">
          <Button type="submit" disabled={profilePending}>
            {profilePending ? "Saving…" : "Save business profile"}
          </Button>
          {profileState.error && <p className="text-sm text-red-600">{profileState.error}</p>}
          {!profileState.error && profileState && <p className="text-sm text-green-700">Saved.</p>}
        </div>
      </form>
    </div>
  );
}
