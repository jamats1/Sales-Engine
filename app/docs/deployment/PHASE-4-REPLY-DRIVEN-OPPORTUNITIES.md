# Phase 4 — Don't stop the sales workflow at a positive email reply

**Date:** 2026-11-19
**Branch:** `feature/reply-driven-opportunities`
**Status: candidate, NOT YET DEPLOYED.** Awaiting approval. **Requires a migration** (widens an enum — see below).

## What this closes

The master brief's own words: "Do not stop the sales workflow at a positive email reply. Implement a commercial CRM." Independently confirmed in this app's own code: the Pipeline page's empty-state copy admitted "They are created from product requirements or vendor-registration programmes" — a full, well-built commercial-opportunity/RFQ/quotation pipeline already existed (stages, demand-class integrity rules, human-gated transitions, event logging), but nothing ever created an opportunity from a real email conversation. A buyer could send a genuine RFQ by email and it would sit in the inbox, fully classified by the AI, and go absolutely nowhere in the pipeline.

## What changed

- **Migration `0018_reply_driven_opportunities`**: widens the `origin` CHECK constraint on `commercial_opportunities` to add `'email_reply'`, via the established rebuild-table pattern (SQLite can't `ALTER` a `CHECK` constraint directly). Kept as its own honest category — distinct from `'manual'` (a human typing one in by hand) and `'independent_demand'` (always requirement-driven, per this service's own existing invariant) — so this channel is labeled for what it actually is. Confirmed all five opportunity-related tables (`commercial_opportunities`, `rfqs`, `quotations`, `opportunity_events`, `product_requirements`) are completely empty in production today, so there is zero real data at risk; the migration still copies rows via `INSERT ... SELECT` rather than a bare `DROP`, so it's correct regardless of when/where it runs.
- **`createOrAdvanceOpportunityFromReply()`** (`src/server/pipeline/opportunities.ts`): maps a qualifying reply classification (`rfq`, `positive_interest`, `meeting_request`, `catalogue_request`, `negotiation`) to a stage + demand class + an honest, classification-derived next action — never a fabricated commercial claim, just a restatement of what the classification already says. At most one *open* (non-won/lost) `email_reply` opportunity per buyer company: a later qualifying reply advances it rather than duplicating it, and never moves it backward (a stray `catalogue_request` after the deal reached `negotiation` doesn't regress it). An `rfq` classification also creates a real `Rfq` row — once; a repeat RFQ reply advances the opportunity but never creates a second one. Every `Rfq` field that isn't actually known (specifications, quantities, target price, deadline) stays null — nothing is extracted or invented from the reply's free text. A buyer whose deal already closed (won/lost) and replies again starts a genuinely *new* opportunity, not a reopened one.
- **`src/server/email/sync.ts`**: calls the above right after a reply's real classification is recorded, for every real reply that resolves to a known company. Wrapped in its own `try`/`catch` — a failure here is logged and never breaks the reply's own ingestion, which has already safely completed by that point.
- **Inbox thread view**: shows a small "Pipeline: rfq received" (or whatever stage) link in the header when the thread's company has a resulting opportunity — closes the loop visibly from the conversation side, not just the pipeline side.
- **Pipeline page**: the origin filter/labels and the now-outdated empty-state copy are updated to include the new channel.

## What this does NOT do (scoped out, honestly)

No structured extraction of specifications, quantities, or target price from a reply's free text — that's a separate, larger NLP task, and inventing those numbers would violate this service's own "never fabricate" principle everywhere else. No dedicated per-opportunity detail page or RFQ/quotation management UI beyond what already existed on the Pipeline page — the app has no such page for *any* opportunity today, contract-driven ones included; building one is a larger, separate piece of work.

## Testing

- `tests/unit/reply-opportunities.test.ts` (8 new tests): non-qualifying classification creates nothing; first qualifying reply creates a real opportunity with the right stage/demand class/next action; an `rfq` reply also creates a real `Rfq` row with every unknown field left null; a second qualifying reply advances the same opportunity instead of duplicating it; a weaker classification never regresses an already-further-along stage; a repeat RFQ reply never creates a second `Rfq` row; a reply after a prior deal was won/lost starts a genuinely new opportunity; the primary contact gets filled in on creation or on a later reply if it was missing.
- `tests/integration/reply-opportunities-sync.test.ts` (4 new tests, through the real `ingestInbound()` path, not just the pure function): an RFQ-classified reply from a known contact creates a real opportunity + Rfq row; a non-qualifying classification creates nothing; a reply from an unresolvable sender creates nothing (never guessed); and — genuinely exercised, not just asserted — a real thrown error inside the opportunity side-effect (via `vi.spyOn`, not a hypothetical) is caught and logged without taking down the reply's own successful ingestion.
- Full suite: 467/467 passing. `npm run typecheck` and `npm run build` both clean.
- Real browser verification: seeded a real company, contact, thread, and an RFQ-classified inbound message, called the real creation function, and confirmed on the real Pipeline page that the opportunity shows "Email reply" origin, "confirmed" demand, "rfq received" stage, and the honest next-action text — and on the real Inbox thread view, confirmed the new "Pipeline: rfq received" link renders in the header.

## Deployment note for when approved

**Needs the migration applied to production Supabase first** — widening the `origin` CHECK constraint (Postgres can do this with a plain `ALTER TABLE ... DROP CONSTRAINT ... ADD CONSTRAINT ...`, unlike SQLite's rebuild). Verify before/after that the constraint now allows `'email_reply'` and that the (currently zero) existing rows are untouched.

Touches both `ai-sales` (Pipeline and Inbox pages) and `ai-sales-mailer` (the real reply-ingestion path, `sync.ts`) — both need restarting, mailer with its usual `--kill-timeout 65000`.
