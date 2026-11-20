# Phase 4 — Excel (.xlsx) contact import, alongside CSV

**Date:** 2026-11-20
**Branch:** `feature/contact-xlsx-import`
**Status: candidate, NOT YET DEPLOYED.** Awaiting approval. **No migration.**

## What this closes

Master brief §6 explicitly asks for "CSV and Excel imports" for Mode B (existing audience). The contact importer deployed earlier today only accepted CSV. Found the gap directly while trying to prove Phase 2 of the revenue-validation brief against Huanda's own real `Huanda Leads.xlsx` file (see the deployment doc/report for why that specific file was set aside rather than imported — a real, separate finding, not a reason to skip Excel support itself).

## What changed

- **Library choice matters here**: the obvious candidate, the npm-published `xlsx` (SheetJS) package, has two real, currently-unpatched advisories — a prototype-pollution issue and a ReDoS — in the version available on the public registry (the maintainer's fix is only distributed through their own CDN, not npm). Since this feature parses files uploaded by any brand editor, that's a genuine attack surface, not a theoretical one. Used `exceljs` instead — actively maintained, no comparable advisories, confirmed via `npm audit` that adding it introduced zero new high/critical vulnerabilities (the vulnerabilities audit reports both before and after are the same five pre-existing dev-tooling issues already in this project, unrelated to this change).
- **`src/server/contacts/csv-import.ts`**: refactored so CSV and xlsx parsing share one row-validation/company-resolution/dedupe core (`importRows`) — only the "turn a file into an array of records" step differs per format. Added `parseXlsxRows()` (first worksheet only; a fully-blank row, common in a real Excel export, is skipped rather than reported as an error; a blank cell within a real row is treated exactly like a missing CSV field). New export: `importContactsFromXlsx()`.
- **The upload action and form**: simplified to a single real `File` upload (`formData.get("file")`) instead of the earlier CSV-only approach of reading text into a hidden field client-side — the server now reads the file's own bytes and decides CSV vs. `.xlsx`/`.xls` by extension. The UI copy and file-picker's `accept` now mention both formats.

## Testing

- `tests/integration/contact-xlsx-import.test.ts` (4 new tests, real `.xlsx` files built with `exceljs` itself, not fixtures): flexible header recognition identical to CSV, with a real traceable source and `discoveredBy: "xlsx_import"`; a fully-blank trailing row is silently skipped, not counted or errored; a blank cell within a real row is treated as a missing field, same as CSV; a header-only (zero data rows) workbook imports cleanly with no error.
- The 7 existing CSV import tests still pass unchanged after the refactor — confirms the shared core wasn't altered, only split out.
- Full suite: 482/482 passing. `npm run typecheck` and `npm run build` both clean.

## Deployment note for when approved

No migration. Touches only `ai-sales` (the Contacts page, the action, one new server file) and adds one new production dependency (`exceljs`, audited clean); `ai-sales-mailer` is unaffected and does not need restarting. Deploying this adds a new dependency, so remember the established extra step: `npm install` in the live `app/` directory too (the symlinked `node_modules` breaks into a real directory the moment the candidate worktree runs its own `npm install`).
