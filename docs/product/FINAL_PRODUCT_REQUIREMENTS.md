# Final Product Requirements — AI Sales OS

Status pass: 2026-12-01. Verified against live code in this repo (branch `feature/ai-sales-rebrand-deployment`), not against prior docs or memory alone. Older docs (`docs/GAP_ANALYSIS.md`, 2026-11-09; `docs/ARCHITECTURE.md`, describes "Sprint 0/1") are superseded by this pass where they disagree — both predate most of what's described as "implemented" below.

Legend: ✅ Implemented · 🟡 Partial · ❌ Must build

## A. Business management

| Capability | Status | Evidence |
|---|---|---|
| Business onboarding | ✅ | `src/server/business-actions.ts`, self-service add-business flow (confirmed in git log: "feat(business): self-service Add Business onboarding") |
| Business profiles | ✅ | `src/server/business-profile.ts` |
| Business-specific settings | ✅ | Settings route exists (`src/app/(app)/settings`) |
| Products and catalogs | ✅ | `src/server/matching/product-catalog-engine.ts`, `product-catalog-seed.ts` — real product-to-company matching engine |
| ICP configuration | ✅ | `icp_segments` table + scoring integration (per [[ai-sales-pipeline-gap-audit]], confirmed fixed 2026-11-19: `fitScore.ts`, `rescore.ts`, `src/server/jobs/pipeline.ts` read segment fields) |
| Countries/target markets | ✅ | `country-registry.ts` under matching |
| Sender accounts (mailboxes) | ✅ | `src/app/(app)/mailboxes` route, real SMTP/IMAP (per credential-blockers memory, mailer runs as its own PM2 process) |
| Team members / permissions | ✅ | `src/server/user-actions.ts` + Settings → Team & Access (deployed per `docs/deployment/PHASE-4A-TEAM-ACCESS.md`, 2026-11-14) — role changes, per-business removal, server-enforced "never zero admins" rule |
| Usage limits (per-business AI/send quota, billing cap) | ❌ | No hits for quota/billing-cap code. **Per-campaign** daily send limits exist (`dailyLimit` field, db layer + actions) — that is a different thing from a business-level usage/spend cap, which does not exist |

## B. Prospect intelligence

| Capability | Status | Evidence |
|---|---|---|
| Company discovery | ✅ | `src/server/discovery/` — multiple real providers (Wikidata, Tavily, Google CSE, CSV) |
| Website research | ✅ | `src/server/fetch/` |
| Company verification | 🟡 | Discovery evidence-tracking exists; no dedicated "verification" stage distinct from scoring |
| Contact discovery | ✅ | `src/server/contacts/` incl. team-page scraping, Hunter.io adapter (fixture-tested only, no live key — per [[ai-sales-credential-blockers]]) |
| Decision-maker identification | 🟡 | Per [[ai-sales-pipeline-gap-audit]]: contact "role" is free text, not normalized into a seniority tier. Unchanged in this pass — no seniority/tier field found in `src/server/contacts/` |
| Contact verification (email) | ✅ | Free MX + disposable-domain checker (`free-verify.ts`), real send-time gate in `send.ts` |
| Duplicate resolution | ✅ | Dedupe precedence logic in both AI-discovery and CSV-import paths (confirmed in contacts/csv-import.ts per memory, still present) |
| Autonomous qualification (AQC) | ✅ | `src/server/aqc/` — dedicated engine, deployed per git log (Phase 8.1-8.4) |
| Product matching | ✅ | `src/server/matching/engine.ts` |
| ICP segmentation | ✅ | see above |
| Prospect scoring | ✅ | `src/server/scoring/` — deterministic `fitScore.ts` |
| Research refresh | 🟡 | Discovery jobs are re-runnable; no distinct "refresh stale research" scheduled job identified — would need Stream A's job-runner audit to confirm definitively |

## C. Campaign management

| Capability | Status | Evidence |
|---|---|---|
| Unlimited campaign creation | ✅ | `src/app/(app)/campaigns` |
| Audience building / segmentation | ✅ | ICP segments feed campaign targeting |
| Email templates | ✅ | email-actions.ts |
| AI personalization | 🟡 | Provider interface real (KIE.ai live per `docs/deployment/PHASE-4-KIE-AI-PROVIDER.md`), but see credential-blockers memory for prior DeepSeek/Moonshot failures — KIE.ai specifically needs re-verification of current live status (out of this stream's scope; Stream A's AI-architecture pass should confirm) |
| Multi-step sequences | ✅ | Per [[ai-sales-pipeline-gap-audit]] Stage 5: "solid/real," sequences with delays |
| Scheduling | ✅ | `src/server/jobs/pipeline.ts`, `runner.ts` |
| Sending limits | ✅ | Per-campaign `dailyLimit`, real enforcement per gap-audit memory |
| Campaign analytics | ✅ | `src/app/(app)/analytics` |
| Follow-up automation | ✅ | Part of multi-step sequences |
| Suppression | ✅ | `src/app/(app)/suppression`, `email_suppressions` table |
| Bounce handling | ✅ | Real DSN parsing + signed webhooks (Resend/Mailgun/SES) — SendGrid webhook signature verification explicitly stubbed (known, unchanged) |
| Reply-driven stopping/advance | ✅ | `createOrAdvanceOpportunityFromReply()`, wired into `sync.ts` (confirmed deployed 2026-11-19 per memory) |

## D. Communication infrastructure

| Capability | Status | Evidence |
|---|---|---|
| Email | ✅ | Full send/receive, real IMAP sync, real webhooks |
| WhatsApp Business | ❌ | **Not implemented.** Only incidental string match in `src/server/normalize/domain.ts` (unrelated to messaging) — no WhatsApp client, webhook, or template code anywhere in `src/`. This is a from-scratch build, not an extension of something partial. See Stream A/architecture docs for the integration design. |
| Future channel extensibility | ❌ | No channel-abstraction layer exists today — email is the sole first-class channel, with campaign/contact/suppression code written directly against it rather than through a channel interface. Adding WhatsApp without first introducing that abstraction risks duplicating suppression/identity logic per channel. |

## E. AI inbox

| Capability | Status | Evidence |
|---|---|---|
| Unified conversations | ✅ | `src/app/(app)/inbox` |
| Intent classification | 🟡 | `classifyReply()` real and wired in, but per [[ai-sales-credential-blockers]] falls back to `needs_review`/0 confidence whenever `AI_PROVIDER` can't resolve — re-verify current KIE.ai live status before trusting this as fully "working" |
| AI response generation (auto-reply) | ❌ | No evidence of an outbound AI-drafted reply to an inbound message — classification exists, drafting a response does not |
| RFQ extraction | ✅ | `createOrAdvanceOpportunityFromReply()` creates a real `Rfq` row for `rfq`-classified replies |
| Product questions / objection handling | ❌ | No dedicated handling beyond generic classification tags |
| Escalation | 🟡 | `needs_review` classification exists as an implicit escalation path; no explicit human-handoff workflow/notification found |
| Conversation summaries | ❌ | Not found |

## F. CRM and commercial pipeline

| Capability | Status | Evidence |
|---|---|---|
| Contacts / Companies | ✅ | Core entities, both routes exist |
| Opportunities | ✅ | `commercial_opportunities` table, `src/server/pipeline/opportunities.ts` |
| Buying intent | 🟡 | Captured as a classification tag, not a distinct tracked signal/score |
| RFQs | ✅ | Real `Rfq` table + creation path |
| Quotations | 🟡 | `Quotation` table exists (per memory) but per [[ai-sales-pipeline-gap-audit]]: "essentially no dedicated UI beyond the single-opportunity Inbox link" — unchanged in this pass, no quotation-builder UI found |
| Follow-ups | ✅ | Part of sequence engine |
| Orders / won-lost / revenue tracking | ❌ | No `orders` table or revenue-tracking code found in `src/server/pipeline/` or `src/server/db/types.ts` scan — this is the deepest gap in the commercial pipeline: the system can get to a quotation but has no concept of a closed/won order or realized revenue |

## G. Business intelligence

| Capability | Status | Evidence |
|---|---|---|
| Prospecting/campaign performance, reply rates | ✅ | `src/app/(app)/analytics` |
| Positive response rates, RFQ counts | 🟡 | Derivable from existing data; dedicated rollup not confirmed without a deeper analytics-code read (Stream A/analytics territory) |
| Conversion rates, revenue | ❌ | Blocked by the missing Orders/revenue model above — can't report revenue that isn't tracked |
| AI expenditure / acquisition cost | ❌ | No AI-cost-tracking code found (`usage`/`cost` hits were all email/contact related, not AI-spend) |
| Product/country performance | 🟡 | Country registry exists; dedicated performance rollup by product not confirmed |

## Headline must-builds (this pass's view — reconcile with Stream A before finalizing the roadmap)

1. **WhatsApp channel — from zero**, and the channel-abstraction layer that should exist underneath it so email isn't special-cased everywhere.
2. **Orders / won-lost / revenue tracking** — the pipeline currently dead-ends at Quotation with no way to record an actual close.
3. **Business-level usage/billing caps** — currently only per-campaign send limits exist, nothing at the tenant/spend level.
4. **AI response generation + objection handling in the inbox** — classification exists, autonomous drafting of the reply itself does not.
5. **AI-expenditure tracking** — no cost-per-business or cost-per-feature visibility exists today.
