# Phase R2 slice — opportunity workspace and quotation builder

**Date:** 2026-12-31
**Context:** Vercel-only recovery mode. The Hostinger VPS is still unavailable, so
the worker/mailer and Chatwoot foundation remain paused. The commercial revenue
loop is web + Supabase only, so it can be delivered safely in this mode. This
slice does not send email and does not change any mailbox, campaign, recipient
or suppression state.

## What was added

### New opportunity

- Pipeline list now has a **New opportunity** action for editors
  (admin/researcher) and an **Open workspace** link on every row.
- `/pipeline/new` lets an editor create a manual opportunity for an existing
  buyer company in the active workspace, choosing only the evidence-supported
  demand classes (`potential`, `inferred`, `publicly_announced`).
- Opportunities start in `discovered`; nothing is auto-qualified or auto-won.

### Opportunity workspace

New route `/pipeline/[id]`, brand-scoped (another brand's opportunity behaves as
not found). It provides:

- buyer/company header with stage, demand, origin, value and created date;
- inline deal details: next action, estimated value, value basis, 3-letter
  currency and primary contact (contacts are limited to the buyer company);
- stage moves (including `lost`) and a mark-won flow that records an order
  value and notes; won opportunities show their order summary;
- quotation builder and quotation list (below);
- RFQ list (read-only; RFQs continue to be created by the reply pipeline);
- activity timeline from `opportunity_events`, including quotation events;
- buyer contact summary;
- read-only presentation for the `sales` role (no forms, no stage actions, no
  builder, no status buttons; read-only notice instead of `/pipeline/new`).

### Quotation builder and status workflow

- Build a draft line by line: description, quantity, unit price, derived line
  amount and total, currency, optional RFQ link and notes.
- Line items are stored in `quotations.items` as
  `{ schemaVersion: 1, lineItems: [{ description, quantity, unitPrice, amount }] }`.
- Amounts and totals are always recomputed by the server from quantity × unit
  price; the stored/client amount is never trusted.
- Drafts can be edited via `?editQuote=<id>`; submitted and terminal quotations
  are immutable. Only the current draft is highlighted; a non-draft edit target
  falls back to a new draft.
- Forward-only statuses: `draft → submitted → under_negotiation → accepted /
  rejected / expired` (draft can also be rejected/expired; terminal statuses are
  final). `submitted_at` is recorded on the first submit and preserved.
- Accepting a quotation does not silently move the opportunity or create an
  order: the editor still marks the deal won with the actual order value. The
  mark-won form is prefilled from the newest accepted quotation (or the
  opportunity estimate) and displays its source.

## Implementation

- `src/lib/quotation.ts` — shared line-item types, money rounding, payload/read
  helpers and forward-only status map.
- `src/server/pipeline/quotations.ts` — validation, draft create/update,
  status transitions, RFQ/opportunity/brand checks and event logging.
- `src/server/pipeline/opportunities.ts` — additive `setNextAction`, nullable
  primary contact (with no-op when unchanged) and a higher contact lookup limit.
- `src/server/db/types.ts`, `sqlite.ts`, `supabase.ts` — new
  `Repository.updateQuotation` mirrored in both drivers.
- `src/server/actions.ts` — `createManualOpportunityAction`,
  `updateOpportunityDetailsAction`, `saveQuotationAction`,
  `setQuotationStatusAction`; existing stage/won actions now also revalidate
  the workspace path.
- Pipeline pages/components under `src/app/(app)/pipeline/`; app-shell
  breadcrumb titles for the new routes.
- `vitest.config.ts` sets `OUTBOUND_SENDING_ENABLED=true` for the normal mocked
  send-path tests; the production paused path is covered by
  `tests/unit/outbound-mode.test.ts` and live action checks.

No database migration is required: this uses the existing
`commercial_opportunities`, `opportunity_events`, `rfqs`, `quotations` and
`orders` tables from migrations 0009 and 0026. No production customer data was
changed by the build or tests.

## Integrity rules retained

- estimated value requires a value basis and currency (service and DB checks);
- manual demand classes exclude `confirmed` (confirmed needs an RFQ or sourced
  statement);
- primary contact must belong to the buyer company and brand;
- RFQ links must belong to the same opportunity;
- every read/write is brand-scoped; cross-brand access fails;
- only drafts are editable; quotation status moves are forward-only;
- order value > 0 and one order per opportunity remain enforced by the existing
  `closeOpportunityWon` service/DB constraints.

## Verification

- `tsc --noEmit` passes; ESLint passes on all changed files (only pre-existing
  unused-import warnings in db driver files remain).
- Isolated SSR smoke against a real Next server + temporary SQLite database:
  **172/172 assertions passed** covering the pipeline list/new/workspace,
  editor flows, sales read-only, researcher editing, RFQ and quotation states,
  prefill, won/lost states, not-found boundaries and anonymous redirects. The
  log is outside the repo at `ui-smoke/ssr-smoke.log`.
- Vitest was executed in a temporary Vercel test-runner build (the local
  sandbox blocks esbuild/Next/Playwright child processes and GitHub Actions is
  billing-locked). The targeted suite — all `tests/unit` plus
  `pipeline.test.ts`, `quotation-workflow.test.ts`,
  `pipeline-actions.test.ts`, `reply-opportunities-sync.test.ts` — passed
  **339/339 tests across 35 files**, followed by a successful production build.

## Not covered in this slice

- Manual RFQ entry and RFQ status editing; RFQs remain read-only in the
  workspace.
- Quotation PDF/email delivery and automatic stage/value updates on submit or
  accept (deliberately human-gated for now).
- Client-side click-through in a real browser: Playwright/Chromium could not
  launch in the recovery sandbox. Client actions are typechecked, linted, and
  covered at the server/service layer; a production click-through is the final
  check once deployed.
- Clerk Organizations, Chatwoot, workers/mail sync and AI provider recovery
  remain blocked/deferred as described in the R0 status.
