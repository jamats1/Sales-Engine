# Database & Domain Model Audit

61 tables across 25 migrations (`supabase/migrations/0001`–`0025`), traced directly from the real `.sql` files, not from any design doc.

## Tenant isolation architecture

Two independent, reinforcing layers — confirmed by reading the actual SQL, not assumed from naming:

1. **Row-Level Security**, broadly applied (14/25 migrations, ~126 `enable row level security`/`create policy` statements) and independently verified against live JWTs (`app/scripts/supabase-brand-isolation-check.ts`, 5/5 passing per `docs/MIGRATION_REPORT.md:31-35`).
2. **Composite foreign keys that bake brand-scoping into the schema itself**, not just into RLS. Example, `supabase/migrations/0009_commercial_pipeline.sql:52-53,72-73`: `commercial_opportunities` and `opportunity_events` use `foreign key (opportunity_id, brand_id) references ... (id, brand_id)` — a Brand A opportunity *cannot* reference a Brand B contact even if RLS were ever misconfigured, because the FK itself won't allow it. The migration's own comment calls this out explicitly ("a Brand A opportunity can NEVER reference..."). This is a genuinely good defense-in-depth pattern, not just a convention — grade this part of the schema **A**.

## Core entity relationships (focused ER diagram)

The full 61-table schema isn't reproduced here (illegible at that size) — this covers the entities that matter for the sales lifecycle in Part 5 below. Supporting tables (tender/procurement/supplier-registration — a separate, large sub-domain for government tender tracking) are omitted; they follow the same `brand_id`-scoped pattern.

```mermaid
erDiagram
    BRANDS ||--o{ MEMBERSHIPS : "has users via"
    PROFILES ||--o{ MEMBERSHIPS : "belongs to brands via"
    BRANDS ||--o{ BRAND_COMPANIES : scopes
    COMPANIES ||--o{ BRAND_COMPANIES : "discovered for"
    COMPANIES ||--o{ CONTACTS : employs
    COMPANIES ||--o{ COMPANY_EVIDENCE : "has evidence"
    COMPANIES ||--o{ QUALIFICATION_SCORES : scored
    BRANDS ||--o{ ICP_SEGMENTS : defines
    ICP_SEGMENTS ||--o{ QUALIFICATION_SCORES : "scores against"
    BRANDS ||--o{ DISCOVERY_JOBS : runs
    DISCOVERY_JOBS ||--o{ JOB_RESULTS : produces
    BRANDS ||--o{ EMAIL_CAMPAIGNS : owns
    EMAIL_CAMPAIGNS ||--o{ EMAIL_CAMPAIGN_RECIPIENTS : targets
    CONTACTS ||--o{ EMAIL_CAMPAIGN_RECIPIENTS : "is recipient"
    EMAIL_CAMPAIGNS ||--o{ EMAIL_SEQUENCE_STEPS : "has steps"
    CONTACTS ||--o{ EMAIL_THREADS : "has threads"
    EMAIL_THREADS ||--o{ EMAIL_MESSAGES : contains
    EMAIL_CAMPAIGN_RECIPIENTS ||--o{ EMAIL_MESSAGES : "linked optionally"
    COMPANIES ||--o{ COMMERCIAL_OPPORTUNITIES : "is buyer in"
    CONTACTS ||--o{ COMMERCIAL_OPPORTUNITIES : "primary contact for (composite FK incl. brand_id)"
    COMMERCIAL_OPPORTUNITIES ||--o{ OPPORTUNITY_EVENTS : "history"
    COMMERCIAL_OPPORTUNITIES ||--o{ RFQS : "may produce"
    RFQS ||--o{ QUOTATIONS : "answered by"
    COMPANIES ||--o{ COMPANY_PRODUCT_MATCHES : "matched to"
    PRODUCTS ||--o{ COMPANY_PRODUCT_MATCHES : "matched from"
    COMPANIES ||--o{ QUALITY_VALIDATIONS : "AQC-checked"
```

## Sales-lifecycle walkthrough — where records actually connect vs. break

Tracing the target flow (`onboarding → product config → ICP → discovery → verification → enrichment → qualification → campaign → outreach → conversation → buying intent → RFQ → quotation → follow-up → order → revenue`) against the real schema and server code:

| Transition | Status | Evidence |
|---|---|---|
| Discovery → Company record | **Connected** | `discovery_jobs` → `job_results` → `companies`/`brand_companies` (`0001_init.sql:102,133-134`). |
| Company → Contact | **Connected** | `contacts.company_id` FK direct to `companies`. |
| Company → ICP/qualification score | **Connected, fixed 2026-11-19 per prior memory** ([[ai-sales-pipeline-gap-audit]]) | `qualification_scores` references `icp_segments` — re-confirmed the tables exist with this relationship; full scoring-code re-read not repeated in this pass (Stream A time-boxed). |
| Contact → Campaign recipient | **Connected** | `email_campaign_recipients.contact_id` direct FK. |
| Campaign send → Email thread/message | **Connected, with a real gap** | `email_messages` links *optionally* (`on delete set null`) to `contact_id`, `company_id`, `campaign_id`, AND `recipient_id` (`0013_email_infrastructure.sql:111-116`) — i.e. a message's link to its commercial context is soft, not enforced. In practice this is how the system tolerates inbound mail that doesn't map cleanly to a known contact (an honest design choice, not a bug), but it does mean a message *can* exist fully disconnected from any commercial record if those lookups fail. |
| Reply → Opportunity | **Connected** per prior verified memory, file presence re-confirmed (`src/server/pipeline/opportunities.ts`) — not re-tested behaviorally in this pass. | |
| Opportunity → RFQ → Quotation | **Schema connected** (`rfqs`, `quotations` FK chain exists) — **this is the lifecycle's weakest UI link**: per prior memory, there is no dedicated per-opportunity detail page for any opportunity; the only surfaced link is from the Inbox thread view. Confirm with Stream B's UX audit before treating this as closed. | |
| Quotation → Order/Revenue | **F (missing)** | No `orders` table exists in the schema at all (checked the full 61-table list). "Won"/"Lost" and revenue appear to be tracked as a status/field on `commercial_opportunities` itself (not independently verified in this pass), not as a distinct order entity. If the business genuinely needs order-level detail (line items, fulfillment status) separate from the opportunity record, that's a schema gap, not just a UI one. |

## One identity across channels — the real constraint for WhatsApp (Part 7 backend design)

**Finding directly relevant to Part 7:** there is currently no channel-agnostic "conversation" or "customer identity" table — `email_threads`/`email_messages` are email-specific by name and by foreign keys (`mailbox_id`, IMAP-oriented columns). `contacts` is the one table already channel-agnostic enough to serve as the shared identity anchor (it has no email-specific required fields blocking a phone-only contact). 

**Recommended approach when WhatsApp is actually built** (design only — not implemented, per the audit's own rules):
- Keep `contacts` as the single commercial identity (already proven as the anchor for campaigns, opportunities, and RFQs).
- Add a channel-agnostic `conversations` table (`contact_id`, `brand_id`, `channel` enum) sitting *above* today's email-specific `email_threads`, rather than retrofitting `email_threads` to pretend to be generic — avoids corrupting a table that's already working. A new `whatsapp_messages` table would mirror `email_messages`'s optional-FK pattern (soft links to `contact_id`/`company_id`/`campaign_id`), feeding the same `commercial_opportunities`/`rfqs` pipeline that email replies already feed via `opportunities.ts`.
- Suppression: `email_suppressions` is email-specific today; WhatsApp needs its own consent/opt-out record (Meta's platform requires explicit opt-in before marketing templates — this is a Meta policy constraint, not just a nice-to-have column) rather than being shoehorned into the email suppression table.

## Query efficiency / indexing

Not exhaustively audited in this pass (would require `EXPLAIN ANALYZE` against production data, which this audit's rules don't authorize running). Flagging as **not evaluated** rather than guessing a grade — a real follow-up item, not a finding.
