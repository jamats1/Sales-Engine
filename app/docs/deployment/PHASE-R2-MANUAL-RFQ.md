# Phase R2 — manual RFQ capture and status workflow

**Date:** 2026-12-31
**Context:** Vercel-only recovery mode. The mail worker and AI reply classifier
are offline, so RFQs could only appear in the workspace if they already existed
in the database. The quotation builder already allowed linking to an RFQ, but
an editor had no way to record one manually. This slice closes that gap without
any migration or outbound email.

## What was added

### Add RFQ

Inside `/pipeline/[id]` → RFQs, editors on an **open** opportunity get an
**Add RFQ** toggle and form:

- reference (optional, max 160 characters);
- response deadline (optional date input `YYYY-MM-DD`);
- target price (optional positive amount) and 3-letter currency;
- requirements/specifications (optional free text, max 2000 characters);
- quantities (optional free text, max 1000 characters).

Blank fields are stored as unknown/null, never invented. Manual RFQs are
recorded with status `received`, `receivedAt = now`, `sourceId = null`.
Specifications and quantities are stored as
`{ requirements: "<text>" }` and `{ quantities: "<text>" }` and rendered by the
existing RFQ structured blocks.

### Demand/stage rule

Recording an RFQ is human-entered demand evidence. On an open opportunity:

- if the current stage precedes `rfq_received`, the opportunity advances to
  `rfq_received` and a stage event is logged;
- demand class is changed to `confirmed` through the existing evidence-gated
  `setDemandClass` service (evidence: the new RFQ id); a later stage is never
  moved backwards;
- `won` and `lost` opportunities reject new RFQs and remain closed.

This mirrors the automatic RFQ-reply path. The form and card copy explicitly
state that recording an RFQ confirms demand and advances an early-stage open
opportunity, and that stage never moves backwards.

### RFQ status workflow

Editors get forward-only status controls on each RFQ:

- `received → in_preparation | responded | expired | withdrawn`
- `in_preparation → responded | expired | withdrawn`
- `responded → expired | withdrawn`
- `expired` and `withdrawn` are terminal

`@/lib/rfq` holds the labels and transition map shared by UI and server. Each
status move logs an `rfq_status` event on the opportunity timeline. Status
controls remain available to editors on closed opportunities so historical RFQ
records can be corrected; only adding a new RFQ is gated by the opportunity
being open. Sales remains read-only.

### Quotation linkage

After a manual RFQ is recorded, it automatically appears in the quotation
builder's **Linked RFQ** selector and the quotation list's RFQ reference links
to its card (`#rfq-<id>`). RFQ price/currency also become the workspace default
when no quote/opportunity currency exists.

## Implementation

- `src/lib/rfq.ts` — status labels, forward-only transitions and type guard.
- `src/server/pipeline/rfqs.ts` — manual RFQ validation/normalisation,
  opportunity/brand lookup, stage/demand evidence updates and status transitions.
- `src/server/pipeline/opportunities.ts` — added `stageIndex` export.
- `src/server/actions.ts` — `createRfqAction`, `setRfqStatusAction` with editor
  guard, audit events and path revalidation.
- `src/app/(app)/pipeline/[id]/rfq-form.tsx`,
  `rfq-status-buttons.tsx` — client controls; `rfq-list.tsx`, `page.tsx` and
  `opportunity-ui.ts` wired to the shared RFQ constants.
- No database migration: uses existing `rfqs`, `opportunity_events` and
  `commercial_opportunities` columns from migration 0009.

## Verification

- `tsc --noEmit` passes; ESLint passes on all changed files.
- Full unit + integration suite in a temporary Vercel test-runner build:
  **73 files passed / 12 skipped; 591 tests passed / 55 live-Supabase tests
  skipped**, followed by a successful Next production build.
- New tests cover free-text/price/currency/date normalisation, stage and demand
  evidence advancement, later-stage non-regression, closed-opportunity
  rejection, forward-only status moves, terminal states, brand isolation and
  sales-role rejection.
- Isolated Next + temporary SQLite SSR/action smoke: **249/249 assertions
  passed** (172 round-1 regression + 77 RFQ checks). This exercised real
  `createRfqAction` and `setRfqStatusAction` calls plus rendered results:
  Add RFQ toggle/form fields and policy copy, created RFQ card (reference,
  status, target price, deadline, requirements, quantities), stage/demand badge
  changes, RFQ appearing in the quotation selector and timeline, later-stage
  non-regression, all optional RFQ fields, forward status moves, terminal
  buttons disappearing, invalid-input errors, closed opportunities and sales
  read-only views.

## Known limitations

- Real browser click-through could not be executed in the recovery sandbox
  (Playwright/Next/tsx child processes are blocked). Client `useActionState`
  submit, Add RFQ open/close, and status-button clicks are typechecked/linted
  and their server actions were invoked directly, but one browser click-through
  in production remains.
- RFQ details are not editable after creation; corrections are represented by
  creating a new RFQ or moving the status. Quotation drafts remain editable.
- RFQ quantities/specifications are free-text blocks; no structured line-item
  RFQ parser or document extraction is included.
- No email/reply sync or AI extraction is wired to manually recorded RFQs.
  Those remain blocked on the worker/AI recovery.
