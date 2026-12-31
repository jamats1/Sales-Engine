"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Info, Plus, X } from "lucide-react";
import { createRfqAction } from "@/server/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormError } from "./form-error";
import { uiErrorMessage } from "./opportunity-ui";

interface RfqFormState {
  error: string | null;
  id?: string;
}

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;

/** Mirror the server's date-only validation so bad dates get an inline message. */
function isValidDateOnly(value: string): boolean {
  if (!DATE_ONLY_RE.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/**
 * "Add RFQ" toggle + manual RFQ capture form for editors on open
 * opportunities. `createRfqAction` records the RFQ and (server-side) confirms
 * demand and advances an early-stage opportunity to `rfq_received`.
 *
 * The form stays in the DOM (hidden while collapsed) so the toggle is a plain
 * show/hide and every field is server-rendered; closed opportunities and sales
 * users never receive this component at all.
 */
export function RfqForm({
  opportunityId,
  defaultCurrency,
}: {
  opportunityId: string;
  defaultCurrency: string;
}) {
  const router = useRouter();
  const referenceRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const [visibleError, setVisibleError] = useState<string | null>(null);

  const [reference, setReference] = useState("");
  const [specifications, setSpecifications] = useState("");
  const [quantities, setQuantities] = useState("");
  const [targetPrice, setTargetPrice] = useState("");
  const [currency, setCurrency] = useState(defaultCurrency);
  const [responseDeadline, setResponseDeadline] = useState("");

  useEffect(() => {
    if (open) referenceRef.current?.focus();
  }, [open]);

  const resetFields = () => {
    setReference("");
    setSpecifications("");
    setQuantities("");
    setTargetPrice("");
    setCurrency(defaultCurrency);
    setResponseDeadline("");
  };

  const [, formAction, pending] = useActionState(
    async (prev: RfqFormState, formData: FormData): Promise<RfqFormState> => {
      const ref = reference.trim();
      const specs = specifications.trim();
      const qtys = quantities.trim();
      const priceRaw = targetPrice.trim();
      const ccy = currency.trim().toUpperCase();
      const deadline = responseDeadline.trim();

      const fail = (message: string): RfqFormState => {
        setVisibleError(message);
        return { error: message };
      };

      if (ref.length > 160) return fail("RFQ reference must be 160 characters or fewer.");
      if (specs.length > 2000) {
        return fail("Requirements / specifications must be 2000 characters or fewer.");
      }
      if (qtys.length > 1000) return fail("Quantities must be 1000 characters or fewer.");

      let normalizedPrice = "";
      if (priceRaw !== "") {
        const parsed = Number(priceRaw);
        if (!Number.isFinite(parsed) || parsed <= 0) {
          return fail("Target price must be a positive number. Clear the field to leave it unset.");
        }
        normalizedPrice = String(Math.round((parsed + Number.EPSILON) * 100) / 100);
      }
      if (ccy && !CURRENCY_RE.test(ccy)) return fail("Currency must be a 3-letter code such as USD.");
      if (normalizedPrice !== "" && !ccy) {
        return fail("Currency is required when a target price is entered.");
      }
      if (deadline && !isValidDateOnly(deadline)) {
        return fail("Response deadline must be a valid date.");
      }

      formData.set("opportunityId", opportunityId);
      formData.set("reference", ref);
      formData.set("specifications", specs);
      formData.set("quantities", qtys);
      formData.set("targetPrice", normalizedPrice);
      formData.set("currency", ccy);
      formData.set("responseDeadline", deadline);

      let result: RfqFormState;
      try {
        result = await createRfqAction(prev, formData);
      } catch (err) {
        return fail(uiErrorMessage(err, "Could not record the RFQ. Please try again."));
      }
      if (result.error) {
        setVisibleError(result.error);
        return result;
      }

      // Saved: close the form, clear the draft fields, and let the server page
      // re-render with the new RFQ, confirmed demand and any stage advance.
      setVisibleError(null);
      resetFields();
      setOpen(false);
      setSaved(true);
      router.refresh();
      return result;
    },
    { error: null, id: undefined },
  );

  const openForm = () => {
    setSaved(false);
    setVisibleError(null);
    setOpen(true);
  };

  const closeForm = () => {
    if (pending) return;
    setOpen(false);
    setVisibleError(null);
    resetFields();
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          variant={open ? "secondary" : "outline"}
          size="sm"
          onClick={() => (open ? closeForm() : openForm())}
          aria-expanded={open}
          aria-controls="rfq-form-panel"
          disabled={pending}
        >
          <Plus className="h-3.5 w-3.5" />
          Add RFQ
        </Button>
        {saved && !open && (
          <span
            role="status"
            className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            RFQ recorded. Demand is now confirmed.
          </span>
        )}
      </div>

      <form
        id="rfq-form-panel"
        action={formAction}
        hidden={!open}
        noValidate
        className="space-y-3 rounded-lg border bg-secondary/20 p-3 sm:p-4"
      >
        <input type="hidden" name="opportunityId" value={opportunityId} />

        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-sm font-semibold">Record an RFQ from the buyer</div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Enter only what the buyer actually sent — blank fields stay unknown.
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Close RFQ form"
            title="Close RFQ form"
            onClick={closeForm}
            disabled={pending}
            className="h-7 w-7 shrink-0 text-muted-foreground"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex items-start gap-2 rounded-md border border-primary/25 bg-primary/5 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
          <p>
            Recording an RFQ{" "}
            <span className="font-medium text-foreground">confirms demand</span> and advances an early-stage
            open opportunity to{" "}
            <span className="font-medium text-foreground">RFQ received</span>. A later stage is never moved
            backwards.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="rfq-reference" className="field-label">
              Reference <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <Input
              ref={referenceRef}
              id="rfq-reference"
              name="reference"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              maxLength={160}
              placeholder="e.g. RFQ-2026-014 or the buyer's email subject"
              autoComplete="off"
              disabled={pending}
            />
          </div>
          <div>
            <label htmlFor="rfq-responseDeadline" className="field-label">
              Response deadline <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <Input
              id="rfq-responseDeadline"
              name="responseDeadline"
              type="date"
              value={responseDeadline}
              onChange={(event) => setResponseDeadline(event.target.value)}
              disabled={pending}
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_120px]">
          <div>
            <label htmlFor="rfq-targetPrice" className="field-label">
              Target price <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <Input
              id="rfq-targetPrice"
              name="targetPrice"
              type="number"
              inputMode="decimal"
              min="0.01"
              step="0.01"
              value={targetPrice}
              onChange={(event) => setTargetPrice(event.target.value)}
              placeholder="e.g. 5000"
              disabled={pending}
              aria-describedby="rfq-price-help"
            />
          </div>
          <div>
            <label htmlFor="rfq-currency" className="field-label">
              Currency
            </label>
            <Input
              id="rfq-currency"
              name="currency"
              value={currency}
              onChange={(event) => setCurrency(event.target.value.toUpperCase())}
              maxLength={3}
              placeholder="USD"
              autoComplete="off"
              className="uppercase"
              disabled={pending}
              required={targetPrice.trim() !== ""}
              aria-describedby="rfq-price-help"
            />
          </div>
        </div>
        <p id="rfq-price-help" className="text-xs text-muted-foreground">
          Currency is required when a target price is entered; otherwise both are optional.
        </p>

        <div>
          <label htmlFor="rfq-specifications" className="field-label">
            Specifications <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <Textarea
            id="rfq-specifications"
            name="specifications"
            rows={3}
            maxLength={2000}
            value={specifications}
            onChange={(event) => setSpecifications(event.target.value)}
            placeholder="What the buyer asked for — e.g. Material: ABS; Finish: matte; 24-piece pack."
            disabled={pending}
          />
        </div>

        <div>
          <label htmlFor="rfq-quantities" className="field-label">
            Quantities <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <Textarea
            id="rfq-quantities"
            name="quantities"
            rows={2}
            maxLength={1000}
            value={quantities}
            onChange={(event) => setQuantities(event.target.value)}
            placeholder="e.g. 40 units (24-pack); installation for 2 sites."
            disabled={pending}
          />
        </div>

        <FormError message={visibleError} />

        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          <Button type="submit" disabled={pending}>
            {pending ? "Recording RFQ…" : "Record RFQ"}
          </Button>
          <Button type="button" variant="ghost" onClick={closeForm} disabled={pending}>
            Cancel
          </Button>
          <span className="ml-auto text-xs text-muted-foreground">
            All fields are optional unless a target price is set.
          </span>
        </div>
      </form>
    </div>
  );
}
