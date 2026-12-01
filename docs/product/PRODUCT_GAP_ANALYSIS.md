# Product Gap Analysis — AI Sales OS

2026-12-01 pass. This reconciles two things that look at the same system from different angles:

1. **[[ai-sales-pipeline-gap-audit]]** (session memory, last updated 2026-11-20) — scored against Explee's 7-stage outbound pipeline (understand business → define buyers → find contacts → check addresses → write/send → handle responses → adjust campaigns).
2. **This pass** — scored against the fuller 7-module product definition in `FINAL_PRODUCT_REQUIREMENTS.md` (business mgmt, prospect intel, campaigns, communication, AI inbox, CRM, BI), re-verified against live code today.

## Where they agree (confirmed, not just carried over)

- Stage 4 (email verification) and Stage 2 (ICP targeting) are genuinely fixed and still fixed — re-confirmed via `free-verify.ts`, `icp_segments` wiring, no regression found.
- Stage 6 (reply handling) creates real opportunities, not just classifications — re-confirmed via `createOrAdvanceOpportunityFromReply()`.
- Stage 7 (campaign adjustment) is still safety-net-only (auto-pause on bounce/complaint), never performance-based reallocation — re-confirmed, no new code in `src/server/jobs/` changes this.
- SendGrid webhook signature verification is still stubbed — re-confirmed, no change found.
- Contact "role" is still free text, no seniority/decision-maker tier — re-confirmed.

## Where this pass goes further than the memory

The memory's 7-stage frame doesn't have room for things the fuller product definition surfaces as real gaps:

- **No channel beyond email at all.** The 7-stage Explee frame only ever measured email; it has no slot for "what about WhatsApp." This pass's Part D (`FINAL_PRODUCT_REQUIREMENTS.md`) makes that gap explicit and sizes it: it's a from-scratch build, not a partial feature.
- **No revenue/order model.** The 7-stage frame ends at "send → handle responses → adjust campaigns" — it never asks what happens after a deal closes. This pass found there's genuinely no Orders table or won/lost/revenue tracking anywhere. This is arguably the single biggest gap in the whole system: every other piece of the product (discovery, scoring, campaigns, AI inbox, BI) ultimately exists to produce a sale, and the system cannot currently record that a sale happened.
- **Team/permissions is actually done, not open.** The older `docs/GAP_ANALYSIS.md` (2026-11-09) and casual assumption going in treated "who can access a business" as unresolved. It was closed 2026-11-14 (`docs/deployment/PHASE-4A-TEAM-ACCESS.md`) — real roles, real per-business removal, server-enforced admin-floor. Worth stating plainly so it doesn't get rebuilt.
- **AI expenditure has no visibility at all.** Not just "disabled," as the credential-blockers memory frames the AI-provider issue — even when AI calls succeed (KIE.ai), there is no code anywhere tracking what they cost. The platform could run up real AI spend today with zero internal visibility into it.

## Where the two disagree, and which to trust

They don't substantively disagree on anything this pass checked — the memory's claims about Stages 2/4/5/6/7 all held up against live code today. Where the memory is silent (WhatsApp, revenue, AI-cost-tracking, team/permissions) is not disagreement, it's a framing gap in the 7-stage model itself, not a code change since 2026-11-20.

**Trust rule for future work:** the 7-stage memory remains accurate for the narrow email-outbound-pipeline question it was built to answer. For anything involving a second channel, closed revenue, or business-level cost/usage — those categories, use this document and `FINAL_PRODUCT_REQUIREMENTS.md` instead, since the 7-stage frame structurally can't represent them.

## Net must-build list for a "genuinely complete" product (unprioritized here — see the master roadmap doc for P0-P3)

1. WhatsApp channel + channel-abstraction layer
2. Orders / revenue / won-lost tracking
3. AI-expenditure tracking (dev and prod separately, per the token-optimization doc's related recommendation)
4. Business-level usage/billing caps
5. Autonomous AI reply drafting + objection handling in the inbox (today: classification only)
6. Contact seniority/decision-maker normalization
7. Quotation builder UI (the `Quotation` table exists; there is still no UI to build one)
8. SendGrid webhook signature verification (small, known, still open)
