"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle } from "lucide-react";
import { createManualOpportunityAction } from "@/server/actions";
import { Button, buttonVariants } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export interface BuyerOption {
  id: string;
  displayName: string;
  countryCode: string | null;
  industry: string | null;
}

const DEMAND_OPTIONS = [
  {
    value: "potential",
    label: "Potential",
    description: "A plausible buyer. No direct evidence of demand yet.",
  },
  {
    value: "inferred",
    label: "Inferred",
    description: "Signals suggest a need, but the buyer has not stated it directly.",
  },
  {
    value: "publicly_announced",
    label: "Publicly announced",
    description: "The buyer has publicly announced the requirement or tender.",
  },
] as const;

type DemandValue = (typeof DEMAND_OPTIONS)[number]["value"];

interface FormState {
  error: string | null;
  id?: string;
}

function buyerOptionLabel(buyer: BuyerOption): string {
  const meta = [buyer.countryCode, buyer.industry].filter(Boolean).join(" · ");
  return meta ? `${buyer.displayName} — ${meta}` : buyer.displayName;
}

export function NewOpportunityForm({ buyers, brandName }: { buyers: BuyerOption[]; brandName: string }) {
  const router = useRouter();
  const [demandClass, setDemandClass] = useState<DemandValue>("potential");
  // With a single buyer there is no real choice to make; preselect it.
  const defaultBuyer = buyers.length === 1 && buyers[0] ? buyers[0].id : "";

  const [state, formAction, pending] = useActionState(
    async (prev: FormState, formData: FormData): Promise<FormState> => {
      const buyerCompanyId = String(formData.get("buyerCompanyId") ?? "").trim();
      const demand = String(formData.get("demandClass") ?? "").trim();
      const nextAction = String(formData.get("nextAction") ?? "").trim();
      if (!buyerCompanyId) return { error: "Choose a buyer company." };
      if (!DEMAND_OPTIONS.some((option) => option.value === demand)) {
        return { error: "Choose a valid demand class." };
      }
      if (nextAction.length > 500) {
        return { error: "Next action must be 500 characters or fewer." };
      }
      const result = await createManualOpportunityAction(prev, formData);
      if (!result.error && result.id) {
        router.push(`/pipeline/${result.id}`);
      }
      return result;
    },
    { error: null, id: undefined },
  );

  return (
    <form action={formAction} className="space-y-5">
      <div>
        <label htmlFor="buyerCompanyId" className="field-label">
          Buyer company
        </label>
        <Select
          id="buyerCompanyId"
          name="buyerCompanyId"
          defaultValue={defaultBuyer}
          required
          disabled={pending}
          aria-describedby="buyer-company-help"
        >
          <option value="" disabled>
            Select a buyer company…
          </option>
          {buyers.map((buyer) => (
            <option key={buyer.id} value={buyer.id}>
              {buyerOptionLabel(buyer)}
            </option>
          ))}
        </Select>
        <p id="buyer-company-help" className="mt-1 text-xs text-muted-foreground">
          Only companies already in {brandName} can be linked. Add or import the buyer under Companies first
          if it is missing.
        </p>
      </div>

      <fieldset>
        <legend className="field-label">Demand class</legend>
        <div className="grid gap-2 md:grid-cols-3">
          {DEMAND_OPTIONS.map((option) => {
            const active = demandClass === option.value;
            return (
              <label
                key={option.value}
                className={cn(
                  "flex cursor-pointer gap-2.5 rounded-lg border p-3 transition-colors",
                  active
                    ? "border-primary bg-primary/10"
                    : "border-border bg-secondary/20 hover:bg-accent/50",
                  pending && "cursor-not-allowed opacity-70",
                )}
              >
                <input
                  type="radio"
                  name="demandClass"
                  value={option.value}
                  checked={active}
                  onChange={() => setDemandClass(option.value)}
                  disabled={pending}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[hsl(var(--primary))]"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{option.label}</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                    {option.description}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground">
          Confirmed demand needs an RFQ or a sourced buyer statement, so it is not offered for manual entry.
          Demand evidence also caps how high fit can be scored.
        </p>
      </fieldset>

      <div>
        <label htmlFor="nextAction" className="field-label">
          Next action <span className="font-normal text-muted-foreground">(optional)</span>
        </label>
        <Textarea
          id="nextAction"
          name="nextAction"
          rows={2}
          maxLength={500}
          placeholder="e.g. Research buyer and qualify demand"
          disabled={pending}
          aria-describedby="next-action-help"
        />
        <p id="next-action-help" className="mt-1 text-xs text-muted-foreground">
          A short reminder of what to do next. You can change it later in the workspace.
        </p>
      </div>

      {state.error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{state.error}</span>
        </div>
      )}

      <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Creating opportunity…" : "Create opportunity"}
          </Button>
          <Link href="/pipeline" className={buttonVariants({ variant: "ghost" })}>
            Cancel
          </Link>
        </div>
        <p className="text-xs text-muted-foreground">Creates a commercial record only — no email is sent.</p>
      </div>
    </form>
  );
}
