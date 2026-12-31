"use client";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { closeOpportunityWonAction, transitionOpportunityStageAction } from "@/server/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { OpportunityStage } from "@/server/db/types";
import { FormError } from "./form-error";
import { STAGES, STAGE_LABELS, uiErrorMessage } from "./opportunity-ui";

interface ActionState {
  error: string | null;
  ok?: boolean;
}

/**
 * Stage moves and the mark-won close for an open opportunity.
 *
 * `transitionOpportunityStageAction` / `closeOpportunityWonAction` are
 * throwing server actions, so each form wraps its call in try/catch inside a
 * `useActionState` action and surfaces any failure inline. `won` is
 * intentionally absent from the stage picker: it is only reachable through
 * the mark-won form so an order value is always captured first.
 */
export function OpportunityStagePanel({
  opportunityId,
  currentStage,
  prefillValue,
  prefillCurrency,
  prefillNote,
}: {
  opportunityId: string;
  currentStage: OpportunityStage;
  prefillValue: number | null;
  prefillCurrency: string;
  prefillNote: string | null;
}) {
  const router = useRouter();

  const [moveState, moveAction, movePending] = useActionState(
    async (_prev: ActionState, formData: FormData): Promise<ActionState> => {
      const stage = String(formData.get("stage") ?? "").trim();
      if (!stage) return { error: "Choose a stage to move to." };
      if (stage === "won") {
        return { error: "Use the mark-won form to close this opportunity as won and record an order value." };
      }
      if (stage === currentStage) return { error: "This opportunity is already in that stage." };
      formData.set("opportunityId", opportunityId);
      try {
        await transitionOpportunityStageAction(formData);
        router.refresh();
        return { error: null, ok: true };
      } catch (err) {
        return {
          error: uiErrorMessage(err, "Could not move the opportunity. Please try again."),
          ok: false,
        };
      }
    },
    { error: null },
  );

  const [wonState, wonAction, wonPending] = useActionState(
    async (_prev: ActionState, formData: FormData): Promise<ActionState> => {
      const valueRaw = String(formData.get("value") ?? "").trim();
      const currencyRaw = String(formData.get("currency") ?? "").trim();
      const value = Number(valueRaw);
      if (valueRaw === "" || !Number.isFinite(value) || value <= 0) {
        return { error: "Enter an order value greater than zero.", ok: false };
      }
      if (!/^[A-Za-z]{3}$/.test(currencyRaw)) {
        return { error: "Enter a 3-letter order currency such as USD.", ok: false };
      }
      formData.set("opportunityId", opportunityId);
      formData.set("value", String(value));
      formData.set("currency", currencyRaw.toUpperCase());
      try {
        await closeOpportunityWonAction(formData);
        router.refresh();
        return { error: null, ok: true };
      } catch (err) {
        return {
          error: uiErrorMessage(err, "Could not mark the opportunity as won. Please try again."),
          ok: false,
        };
      }
    },
    { error: null },
  );

  const moveOptions = STAGES.filter((stage) => stage !== currentStage && stage !== "won");

  return (
    <div className="space-y-5">
      <form action={moveAction} className="space-y-2.5" noValidate>
        <input type="hidden" name="opportunityId" value={opportunityId} />
        <label htmlFor="move-stage" className="field-label">
          Move to another stage
        </label>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Select
            id="move-stage"
            name="stage"
            defaultValue=""
            disabled={movePending}
            className="sm:max-w-xs"
            aria-describedby="move-stage-help"
          >
            <option value="" disabled>
              Choose a stage…
            </option>
            {moveOptions.map((stage) => (
              <option key={stage} value={stage}>
                {STAGE_LABELS[stage]}
              </option>
            ))}
          </Select>
          <Button type="submit" variant="outline" disabled={movePending} className="sm:shrink-0">
            {movePending ? "Moving…" : "Move stage"}
          </Button>
        </div>
        <p id="move-stage-help" className="text-xs leading-relaxed text-muted-foreground">
          Stages can move freely, including to <span className="font-medium">lost</span> (which closes the
          opportunity). <span className="font-medium">Won</span> is deliberately not offered here — use the
          mark-won form below so an order value is always recorded.
        </p>
        <FormError message={moveState.error} />
      </form>

      <div className="border-t" />

      <form action={wonAction} className="space-y-3" noValidate>
        <input type="hidden" name="opportunityId" value={opportunityId} />
        <div>
          <div className="field-label">Mark won</div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Closes the opportunity as won and creates the order with the value below. This cannot be undone
            from the workspace.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_110px]">
          <div>
            <label htmlFor="won-value" className="field-label">
              Order value
            </label>
            <Input
              id="won-value"
              name="value"
              type="number"
              inputMode="decimal"
              min="0.01"
              step="0.01"
              required
              defaultValue={prefillValue ?? ""}
              placeholder="0.00"
              disabled={wonPending}
              aria-describedby="won-prefill-help"
            />
          </div>
          <div>
            <label htmlFor="won-currency" className="field-label">
              Currency
            </label>
            <Input
              id="won-currency"
              name="currency"
              maxLength={3}
              required
              defaultValue={prefillCurrency}
              placeholder="USD"
              autoComplete="off"
              className="uppercase"
              disabled={wonPending}
              aria-describedby="won-prefill-help"
            />
          </div>
        </div>
        <p id="won-prefill-help" className="text-xs text-muted-foreground">
          {prefillNote ?? "No accepted quotation or estimated value yet — enter the final order value."}
        </p>

        <div>
          <label htmlFor="won-notes" className="field-label">
            Order notes <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <Textarea
            id="won-notes"
            name="notes"
            rows={2}
            placeholder="PO reference, payment terms, delivery notes…"
            disabled={wonPending}
          />
        </div>

        <FormError message={wonState.error} />

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            disabled={wonPending}
            className="bg-emerald-600 text-white hover:bg-emerald-500"
          >
            <CheckCircle2 className="h-4 w-4" />
            {wonPending ? "Recording order…" : "Mark won"}
          </Button>
          <span className="text-xs text-muted-foreground">Creates the order, then closes as won.</span>
        </div>
      </form>
    </div>
  );
}
