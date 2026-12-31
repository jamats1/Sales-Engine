"use client";

import Link from "next/link";
import { useActionState, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Info, Plus, Trash2 } from "lucide-react";
import { saveQuotationAction } from "@/server/actions";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  lineAmount,
  quotationTotal,
  type QuotationLineItem,
} from "@/lib/quotation";
import { cn } from "@/lib/utils";
import { FormError } from "./form-error";
import { formatMoney } from "./opportunity-ui";

const MAX_LINE_ITEMS = 50;

export interface BuilderRfq {
  id: string;
  label: string;
}

export interface EditableQuotation {
  id: string;
  items: QuotationLineItem[];
  currency: string;
  notes: string;
  rfqId: string | null;
}

interface DraftRow {
  key: string;
  description: string;
  quantity: string;
  unitPrice: string;
}

interface SaveState {
  error: string | null;
  quoteId?: string;
}

function rowAmount(row: Pick<DraftRow, "quantity" | "unitPrice">): number | null {
  if (row.quantity.trim() === "" || row.unitPrice.trim() === "") return null;
  const quantity = Number(row.quantity);
  const unitPrice = Number(row.unitPrice);
  if (!Number.isFinite(quantity) || !Number.isFinite(unitPrice)) return null;
  return lineAmount(quantity, unitPrice);
}

/** Validate the draft rows client-side and build the line items to save. */
function buildLineItems(rows: DraftRow[]): { items: QuotationLineItem[]; error: string | null } {
  if (rows.length === 0) return { items: [], error: "Add at least one line item." };
  if (rows.length > MAX_LINE_ITEMS) {
    return { items: [], error: `A quotation can have at most ${MAX_LINE_ITEMS} line items.` };
  }
  const items: QuotationLineItem[] = [];
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (!row) continue;
    const line = index + 1;
    const description = row.description.trim();
    if (!description) return { items: [], error: `Line ${line}: add a description.` };
    if (description.length > 300) {
      return { items: [], error: `Line ${line}: description must be 300 characters or fewer.` };
    }
    const quantity = Number(row.quantity);
    if (row.quantity.trim() === "" || !Number.isFinite(quantity) || quantity <= 0) {
      return { items: [], error: `Line ${line}: quantity must be greater than 0.` };
    }
    if (quantity > 1_000_000_000) {
      return { items: [], error: `Line ${line}: quantity is too large.` };
    }
    const unitPrice = Number(row.unitPrice);
    if (row.unitPrice.trim() === "" || !Number.isFinite(unitPrice) || unitPrice < 0) {
      return { items: [], error: `Line ${line}: unit price must be 0 or more.` };
    }
    if (unitPrice > 1_000_000_000_000) {
      return { items: [], error: `Line ${line}: unit price is too large.` };
    }
    items.push({ description, quantity, unitPrice, amount: lineAmount(quantity, unitPrice) });
  }
  return { items, error: null };
}

/** Best-effort JSON preview for the hidden field (the submit handler rebuilds it). */
function previewItemsJson(rows: DraftRow[]): string {
  const items: { description: string; quantity: number; unitPrice: number }[] = [];
  for (const row of rows) {
    const description = row.description.trim();
    const quantity = Number(row.quantity);
    const unitPrice = Number(row.unitPrice);
    if (!description || row.quantity.trim() === "" || row.unitPrice.trim() === "") continue;
    if (!Number.isFinite(quantity) || !Number.isFinite(unitPrice)) continue;
    items.push({ description, quantity, unitPrice });
  }
  return JSON.stringify(items);
}

/**
 * Quotation builder: create a draft, or edit a draft when the server page
 * resolved `?editQuote=<id>` to an editable draft. Amounts and the total are
 * derived from quantity × unit price as you type; the server recomputes and
 * validates everything again on save.
 */
export function QuotationBuilder({
  opportunityId,
  rfqs,
  defaultCurrency,
  editQuote,
  editUnavailable = false,
}: {
  opportunityId: string;
  rfqs: BuilderRfq[];
  defaultCurrency: string;
  editQuote: EditableQuotation | null;
  editUnavailable?: boolean;
}) {
  const router = useRouter();
  const nextKey = useRef(0);
  const [saved, setSaved] = useState(false);

  const makeRow = (initial?: QuotationLineItem): DraftRow => {
    nextKey.current += 1;
    return {
      key: `row-${nextKey.current}`,
      description: initial?.description ?? "",
      quantity: initial ? String(initial.quantity) : "1",
      unitPrice: initial ? String(initial.unitPrice) : "",
    };
  };

  const [rows, setRows] = useState<DraftRow[]>(() => {
    if (editQuote && editQuote.items.length > 0) return editQuote.items.map((item) => makeRow(item));
    return [makeRow()];
  });
  const [currency, setCurrency] = useState(editQuote?.currency ?? defaultCurrency);
  const [notes, setNotes] = useState(editQuote?.notes ?? "");
  const [rfqId, setRfqId] = useState(editQuote?.rfqId ?? "");

  const liveTotal = quotationTotal(rows.map((row) => ({ amount: rowAmount(row) ?? 0 })));
  const displayCurrency = currency.trim().toUpperCase() || "—";

  const [state, formAction, pending] = useActionState(
    async (prev: SaveState, formData: FormData): Promise<SaveState> => {
      setSaved(false);
      const built = buildLineItems(rows);
      if (built.error) return { error: built.error };

      const normalizedCurrency = currency.trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(normalizedCurrency)) {
        return { error: "Currency must be a 3-letter code such as USD." };
      }
      if (notes.trim().length > 2000) {
        return { error: "Notes must be 2000 characters or fewer." };
      }

      formData.set("opportunityId", opportunityId);
      formData.set(
        "itemsJson",
        JSON.stringify(
          built.items.map(({ description, quantity, unitPrice }) => ({
            description,
            quantity,
            unitPrice,
          })),
        ),
      );
      formData.set("currency", normalizedCurrency);
      formData.set("notes", notes);
      formData.set("rfqId", rfqId);
      if (editQuote) formData.set("quotationId", editQuote.id);
      else formData.delete("quotationId");

      const result = await saveQuotationAction(prev, formData);
      if (result.error) return result;

      if (editQuote) {
        // Leave edit mode: the base URL renders the refreshed list and a
        // fresh builder, with the updated draft highlighted in the list.
        router.replace(`/pipeline/${opportunityId}#quotations`);
      } else {
        setRows([makeRow()]);
        setNotes("");
        setRfqId("");
        setSaved(true);
        router.refresh();
      }
      return result;
    },
    { error: null, quoteId: undefined },
  );

  const updateRow = (key: string, patch: Partial<Omit<DraftRow, "key">>) => {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
    setSaved(false);
  };

  const addRow = () => {
    setRows((current) => (current.length >= MAX_LINE_ITEMS ? current : [...current, makeRow()]));
    setSaved(false);
  };

  const removeRow = (key: string) => {
    setRows((current) => (current.length <= 1 ? current : current.filter((row) => row.key !== key)));
    setSaved(false);
  };

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="opportunityId" value={opportunityId} />
      {editQuote && <input type="hidden" name="quotationId" value={editQuote.id} />}
      <input type="hidden" name="itemsJson" value={previewItemsJson(rows)} />

      {editUnavailable && !editQuote && (
        <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            The quotation you tried to edit is no longer an editable draft — only drafts can be edited. You
            are creating a new draft instead.
          </span>
        </div>
      )}

      <div>
        <div className="mb-1.5 flex flex-wrap items-end justify-between gap-2">
          <div>
            <div className="field-label mb-0">Line items</div>
            <p className="text-xs text-muted-foreground">
              Amounts are calculated as quantity × unit price and recomputed on the server.
            </p>
          </div>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {rows.length} / {MAX_LINE_ITEMS} lines
          </span>
        </div>

        <div className="hidden gap-2 px-1 pb-1 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground/70 sm:grid sm:grid-cols-[minmax(0,1fr)_88px_120px_112px_36px]">
          <span>Description</span>
          <span className="text-right">Qty</span>
          <span className="text-right">Unit price</span>
          <span className="text-right">Amount</span>
          <span aria-hidden="true" />
        </div>

        <div className="space-y-2 sm:space-y-1.5">
          {rows.map((row, index) => {
            const amount = rowAmount(row);
            return (
              <div
                key={row.key}
                className="grid gap-2 rounded-lg border bg-secondary/20 p-2.5 sm:grid-cols-[minmax(0,1fr)_88px_120px_112px_36px] sm:items-center sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0"
              >
                <Input
                  aria-label={`Line ${index + 1} description`}
                  placeholder="Description"
                  value={row.description}
                  onChange={(event) => updateRow(row.key, { description: event.target.value })}
                  maxLength={300}
                  disabled={pending}
                  className="h-8 text-[13px]"
                />
                <Input
                  aria-label={`Line ${index + 1} quantity`}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  placeholder="Qty"
                  value={row.quantity}
                  onChange={(event) => updateRow(row.key, { quantity: event.target.value })}
                  disabled={pending}
                  className="h-8 text-[13px] sm:text-right"
                />
                <Input
                  aria-label={`Line ${index + 1} unit price`}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  placeholder="Unit price"
                  value={row.unitPrice}
                  onChange={(event) => updateRow(row.key, { unitPrice: event.target.value })}
                  disabled={pending}
                  className="h-8 text-[13px] sm:text-right"
                />
                <div className="flex items-center justify-between text-xs tabular-nums sm:justify-end">
                  <span className="text-muted-foreground sm:hidden">Amount</span>
                  <span className={cn("font-medium", amount === null && "text-muted-foreground/50")}>
                    {amount === null ? "—" : formatMoney(amount)}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove line ${index + 1}`}
                  title={rows.length <= 1 ? "At least one line item is required" : "Remove line item"}
                  onClick={() => removeRow(row.key)}
                  disabled={pending || rows.length <= 1}
                  className="h-8 w-8 justify-self-end text-muted-foreground hover:text-destructive disabled:opacity-30"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            );
          })}
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addRow}
            disabled={pending || rows.length >= MAX_LINE_ITEMS}
          >
            <Plus className="h-3.5 w-3.5" />
            Add line item
          </Button>
          {rows.length >= MAX_LINE_ITEMS && (
            <span className="text-xs text-muted-foreground">Maximum {MAX_LINE_ITEMS} line items.</span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-secondary/40 px-3 py-2.5">
        <div className="text-xs text-muted-foreground">
          {`Total · ${rows.length} line item${rows.length === 1 ? "" : "s"}`}
        </div>
        <div className="text-base font-semibold tabular-nums">
          {displayCurrency} {formatMoney(liveTotal)}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="quote-currency" className="field-label">
            Currency
          </label>
          <Input
            id="quote-currency"
            name="currency"
            maxLength={3}
            value={currency}
            onChange={(event) => {
              setCurrency(event.target.value.toUpperCase());
              setSaved(false);
            }}
            placeholder="USD"
            autoComplete="off"
            className="uppercase sm:max-w-[130px]"
            disabled={pending}
            aria-describedby="quote-currency-help"
          />
          <p id="quote-currency-help" className="mt-1 text-xs text-muted-foreground">
            3-letter code. Line amounts and the total are in this currency.
          </p>
        </div>
        <div>
          <label htmlFor="quote-rfq" className="field-label">
            Linked RFQ <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <Select
            id="quote-rfq"
            name="rfqId"
            value={rfqId}
            onChange={(event) => {
              setRfqId(event.target.value);
              setSaved(false);
            }}
            disabled={pending}
            aria-describedby="quote-rfq-help"
          >
            <option value="">No linked RFQ</option>
            {rfqs.map((rfq) => (
              <option key={rfq.id} value={rfq.id}>
                {rfq.label}
              </option>
            ))}
          </Select>
          <p id="quote-rfq-help" className="mt-1 text-xs text-muted-foreground">
            {rfqs.length === 0
              ? "No RFQs are recorded for this opportunity yet."
              : "Link this quotation to the buyer RFQ it answers."}
          </p>
        </div>
      </div>

      <div>
        <label htmlFor="quote-notes" className="field-label">
          Notes <span className="font-normal text-muted-foreground">(optional)</span>
        </label>
        <Textarea
          id="quote-notes"
          name="notes"
          rows={2}
          maxLength={2000}
          value={notes}
          onChange={(event) => {
            setNotes(event.target.value);
            setSaved(false);
          }}
          placeholder="Payment terms, validity, delivery assumptions…"
          disabled={pending}
        />
        <p className="mt-1 text-right text-[11px] text-muted-foreground tabular-nums">{notes.length} / 2000</p>
      </div>

      <FormError message={state.error} />

      <div className="flex flex-wrap items-center gap-3 border-t pt-4">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : editQuote ? "Update draft" : "Save draft"}
        </Button>
        {editQuote && (
          <Link
            href={`/pipeline/${opportunityId}#quotation-builder`}
            className={buttonVariants({ variant: "ghost" })}
            aria-disabled={pending}
          >
            Cancel edit
          </Link>
        )}
        {saved && !state.error && (
          <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Draft saved.
          </span>
        )}
        <span className="ml-auto text-xs text-muted-foreground">
          {editQuote
            ? "Updates this draft in place. Saving returns you to the quotation list."
            : "Saved as a draft — you can keep editing it until it is submitted."}
        </span>
      </div>
    </form>
  );
}
