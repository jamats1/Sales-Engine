# Phase 4 — Excel (.xlsx) contact import, alongside CSV

**Date:** 2026-11-20
**Branch:** `feature/contact-xlsx-import`
**Status: DEPLOYED** 2026-11-20, to production (`sales.huanda.shop`). **No migration.**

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

## Deployment record

No migration. Deployed via the usual candidate-worktree flow, including the extra `npm install` step in the live `app/` directory (new dependency breaks the symlink): merged into `feature/ai-sales-rebrand-deployment`, installed `exceljs` in both the candidate and the live tree, built+typechecked+tested a fresh candidate (482/482, clean), atomic `.next` swap (old build kept as `app/.next.pre-contact-xlsx-import-live`), restarted only `ai-sales` (106 → 107 restarts) — `ai-sales-mailer` correctly left untouched. Confirmed `https://sales.huanda.shop/login` returns HTTP 200, no new errors. `soley-b2b`, `huanda-shop`, `yiwu-wax`, `zhixin` untouched. `pm2 save` run after.
