"use client";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Lock } from "lucide-react";
import { updateOpportunityDetailsAction } from "@/server/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { ValueBasis } from "@/server/db/types";
import { FormError } from "./form-error";
import { VALUE_BASIS_LABELS, VALUE_BASIS_OPTIONS, moneyWithCurrency } from "./opportunity-ui";

export interface ContactOption {
  id: string;
  fullName: string;
  role: string | null;
  email: string | null;
}

export interface DealDetailsInitial {
  nextAction: string | null;
  estimatedValue: number | null;
  currency: string | null;
  valueBasis: ValueBasis | null;
  primaryContactId: string | null;
}

interface DetailsState {
  error: string | null;
  ok?: boolean;
}

/**
 * Deal details editor. Editors get the prefilled form; sales users get the
 * same current values as read-only fields and no form at all.
 */
export function OpportunityDetails({
  opportunityId,
  canEdit,
  initial,
  contacts,
}: {
  opportunityId: string;
  canEdit: boolean;
  initial: DealDetailsInitial;
  contacts: ContactOption[];
}) {
  const router = useRouter();

  const [state, formAction, pending] = useActionState(
    async (prev: DetailsState, formData: FormData): Promise<DetailsState> => {
      const nextAction = String(formData.get("nextAction") ?? "").trim();
      const valueRaw = String(formData.get("estimatedValue") ?? "").trim();
      const basisRaw = String(formData.get("valueBasis") ?? "").trim();
      const currencyRaw = String(formData.get("currency") ?? "").trim();

      if (nextAction.length > 500) {
        return { error: "Next action must be 500 characters or fewer.", ok: false };
      }
      if (valueRaw !== "") {
        const parsed = Number(valueRaw);
        if (!Number.isFinite(parsed) || parsed <= 0) {
          return {
            error: "Estimated value must be a positive number. Clear the field to remove the estimate.",
            ok: false,
          };
        }
        if (!VALUE_BASIS_OPTIONS.some((option) => option.value === basisRaw)) {
          return { error: "Choose a value basis when entering an estimated value.", ok: false };
        }
        if (!/^[A-Za-z]{3}$/.test(currencyRaw)) {
          return { error: "Currency must be a 3-letter code such as USD.", ok: false };
        }
        formData.set("currency", currencyRaw.toUpperCase());
      } else {
        // A cleared estimate has no basis; keep the submitted values consistent.
        formData.set("valueBasis", "");
      }
      formData.set("opportunityId", opportunityId);

      const result = await updateOpportunityDetailsAction(prev, formData);
      if (!result.error) router.refresh();
      return result;
    },
    { error: null, ok: false },
  );

  if (!canEdit) {
    const primary = contacts.find((contact) => contact.id === initial.primaryContactId) ?? null;
    const estimate =
      initial.estimatedValue !== null
        ? moneyWithCurrency(initial.currency, initial.estimatedValue, { compact: true })
        : "Not set";
    const primaryValue = primary
      ? [primary.fullName, primary.role, primary.email].filter(Boolean).join(" · ")
      : initial.primaryContactId
        ? "Assigned contact is not in this buyer's contact list"
        : "Not assigned";

    return (
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <ReadOnlyField label="Next action" value={initial.nextAction?.trim() ? initial.nextAction : "—"} />
          </div>
          <ReadOnlyField label="Estimated value" value={estimate} />
          <ReadOnlyField
            label="Value basis"
            value={initial.valueBasis ? VALUE_BASIS_LABELS[initial.valueBasis] : "—"}
          />
          <div className="sm:col-span-2">
            <ReadOnlyField label="Primary contact" value={primaryValue} />
          </div>
        </div>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          Your role is read-only for commercial pipeline data.
        </p>
      </div>
    );
  }

  const primaryMissing =
    initial.primaryContactId !== null && !contacts.some((contact) => contact.id === initial.primaryContactId);

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="opportunityId" value={opportunityId} />

      <div>
        <label htmlFor="details-nextAction" className="field-label">
          Next action
        </label>
        <Textarea
          id="details-nextAction"
          name="nextAction"
          rows={2}
          maxLength={500}
          defaultValue={initial.nextAction ?? ""}
          placeholder="What is the next step for this opportunity?"
          disabled={pending}
        />
        <p className="mt-1 text-xs text-muted-foreground">
          Shown on the pipeline list so the team knows what happens next.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor="details-estimatedValue" className="field-label">
            Estimated value
          </label>
          <Input
            id="details-estimatedValue"
            name="estimatedValue"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            defaultValue={initial.estimatedValue ?? ""}
            placeholder="e.g. 12500"
            disabled={pending}
            aria-describedby="details-value-help"
          />
        </div>
        <div>
          <label htmlFor="details-currency" className="field-label">
            Currency
          </label>
          <Input
            id="details-currency"
            name="currency"
            maxLength={3}
            defaultValue={initial.currency ?? ""}
            placeholder="USD"
            autoComplete="off"
            className="uppercase"
            disabled={pending}
            aria-describedby="details-value-help"
          />
        </div>
        <div>
          <label htmlFor="details-valueBasis" className="field-label">
            Value basis
          </label>
          <Select
            id="details-valueBasis"
            name="valueBasis"
            defaultValue={initial.valueBasis ?? ""}
            disabled={pending}
            aria-describedby="details-value-help"
          >
            <option value="">Not set</option>
            {VALUE_BASIS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <p id="details-value-help" className="text-xs text-muted-foreground">
        Our estimated sales value — never an award or contract value. An estimate needs a value basis and a
        3-letter currency; clear the value and save to remove it.
      </p>

      <div>
        <label htmlFor="details-primaryContact" className="field-label">
          Primary contact
        </label>
        <Select
          id="details-primaryContact"
          name="primaryContactId"
          defaultValue={initial.primaryContactId ?? ""}
          disabled={pending}
          aria-describedby="details-contact-help"
        >
          <option value="">No primary contact</option>
          {contacts.map((contact) => (
            <option key={contact.id} value={contact.id}>
              {contact.fullName}
              {contact.role ? ` — ${contact.role}` : ""}
            </option>
          ))}
          {primaryMissing && initial.primaryContactId && (
            <option value={initial.primaryContactId}>
              Current primary contact (not in this buyer&apos;s contact list)
            </option>
          )}
        </Select>
        <p id="details-contact-help" className="mt-1 text-xs text-muted-foreground">
          {contacts.length === 0
            ? "No contacts are recorded for this buyer yet. Add contacts under Contacts to assign one."
            : "Only contacts belonging to this buyer company can be assigned. Leave as “No primary contact” to clear it."}
        </p>
      </div>

      <FormError message={state.error} />

      <div className="flex flex-wrap items-center gap-3 border-t pt-4">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save details"}
        </Button>
        {state.ok && !state.error && (
          <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Saved.
          </span>
        )}
      </div>
    </form>
  );
}

function ReadOnlyField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className="mt-1 whitespace-pre-wrap break-words text-sm">{value}</div>
    </div>
  );
}
