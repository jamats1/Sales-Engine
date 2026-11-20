# Phase 4 — Contact-list CSV import (master brief §6, Mode B)

**Date:** 2026-11-20
**Branch:** `feature/contact-csv-import`
**Status: DEPLOYED** 2026-11-20, to production (`sales.huanda.shop`). **No migration needed** — reuses existing tables.

## What this closes

The master brief's Section 6, Mode B ("Existing audience import"): bringing in a contact list the user already has, as distinct from Mode A (AI discovery). Before this, CSV import only existed for *companies* (via the Discovery job pipeline's `csv` provider) — there was no way to bring in an existing list of *people* (name + email + company) at all; every contact had to be added one at a time through the "Add contact" form.

## What changed

- **`src/server/contacts/csv-import.ts`** (`importContactsFromCsv`): parses a CSV with the same flexible, case-insensitive header recognition as the existing company CSV importer (`name`/`company`/`email`/`website`/`country`/`role`/`department`/`phone`/`profile_url`, any order, unrecognised columns ignored — no manual column-mapping screen, matching the existing company-CSV import's own simpler pattern rather than building a second, heavier UI). For each row:
  - Requires a name and a company; a missing one is reported as a per-row **error**, never silently dropped.
  - An email, if present, must be syntactically valid or it's reported as an error — but email itself is optional, matching the existing "Add contact" form's own rule.
  - The company is resolved or created using the exact same dedupe precedence as AI discovery (canonical domain first, then normalized name + country) — cached per import so multiple contacts at one company resolve to the single same company record, not duplicates. Deliberately skips the discovery pipeline's website-fetch + AI fit-scoring step: these are contacts the user already chose to target, not unknown companies needing qualification, so the company is linked at `approved` status with an `imported_contact_list` flag.
  - Duplicate detection against existing contacts (by brand + lowercased email) and within the same file is a single prior query, not a per-row lookup — an already-known email is skipped and reported, never re-created or silently overwritten.
  - Every imported contact gets a real, traceable source (`sourceType: "csv_import"`, one source row per import batch, named after the uploaded file) and is created as **pending** review — same as a contact added by hand. Nothing is auto-approved; this import never bypasses the existing human-gate.
- **`src/app/(app)/contacts/import-form.tsx`** + a small addition to `contacts/page.tsx`: upload a file, see a structured result immediately (created / already-existed / had-a-problem counts, plus a row-by-row table of exactly what went wrong for any error row, with the row number from the original spreadsheet) — matches the brief's own requirement to never silently discard invalid records.
- **`importContactsCsvAction`** in `src/server/actions.ts`: the server action wiring, gated by the same editor-role check as every other write action, plus one audit-log event per import batch (not per row).

## What this does NOT do (scoped out, honestly)

No drag-and-drop (a plain file picker — drag-and-drop is a pure UI nicety on top of the same upload, easy to add later if wanted). No manual column-mapping UI — automatic header recognition only, matching the existing company CSV importer's own simpler convention; if a real list shows up with genuinely unrecognizable headers, that's the signal to add mapping, not before. No background-job queue for very large files — this runs synchronously in one request; tested up to the realistic size of a genuine prospect list, not stress-tested at tens of thousands of rows. No bulk tagging / ICP segment assignment column yet — the brief lists this, but no existing bulk-tag mechanism exists on contacts to hook into yet; flagging as a possible fast follow rather than guessing at a new tagging scheme during this pass. No dedicated "import history" page — the per-run result is shown immediately and the audit-event log captures it, but there's no page listing past import runs; `/sources` already lists every CSV-import source row by filename if that history is ever needed.

## Testing

- `tests/integration/contact-csv-import.test.ts` (7 new tests): flexible column recognition end to end with a real traceable source; a missing name or company is reported as an error, never dropped; a malformed email is reported as an error, never blanked or silently imported; a row with no email at all is valid (email is optional); two contacts at the same domain resolve to one company, not two; an email that already exists for the brand is skipped as a duplicate, not re-created; two rows in the same file with the same email create one and skip the second.
- Full suite: 474/474 passing. `npm run typecheck` and `npm run build` both clean.
- Real browser verification: uploaded a 5-row sample file (2 valid rows at the same company, 1 valid row at a different company, 1 missing-name row, 1 malformed-email row) through the real Contacts page — confirmed 3 created / 0 duplicates / 2 flagged with their exact reasons, confirmed the two same-company contacts share one company record, confirmed the new contacts show up in the real contacts table as `pending` with `found` email status and `via csv_import` attribution. Re-uploaded the identical file a second time and confirmed the UI's own "safe to re-upload" claim is actually true: 0 created, 3 skipped as duplicates, same 2 errors reported identically.

## Deployment record

No database migration — uses existing `contacts`, `companies`, `brand_companies`, and `sources` tables as-is. Deployed via the usual candidate-worktree flow: merged into `feature/ai-sales-rebrand-deployment`, built+typechecked+tested a fresh candidate (474/474, clean), atomic `.next` swap (old build kept as `app/.next.pre-contact-csv-import-live`), restarted only `ai-sales` (104 → 105 restarts) — `ai-sales-mailer` correctly left untouched since this feature doesn't touch it. Confirmed `https://sales.huanda.shop/login` returns HTTP 200, no new errors in the process log. `soley-b2b`, `huanda-shop`, `yiwu-wax`, `zhixin` untouched. `pm2 save` run after.
