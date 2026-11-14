# Backlog — Workflow & Compliance Gaps (not scheduled, concrete acceptance criteria)

**Date:** 2026-11-12
**Status:** Documentation only. No code written, no branch created. These three items were explicitly separated from the fix work in Phases 2B–2F because each is larger than a minimal fix — they're product/workflow decisions as much as engineering ones. This document exists so a future decision to schedule one doesn't have to start from "what did we mean by that" again.

---

## 1. ICP Segments and Campaign targeting are disconnected systems

**Current state, confirmed in code:** zero references to a segment ID anywhere in the campaign-creation or campaign-recipient code (`src/app/(app)/campaigns/`, `src/server/email-actions.ts`). A user can define an ICP Segment on `/segments`, and separately create a Campaign and add recipients on `/campaigns` — nothing connects the two. Defining a segment has no effect on which companies/contacts a campaign can target.

**Why this matters:** the stated purpose of ICP Segments (per the product brief) is to define who's worth targeting; the stated purpose of Campaigns is to reach them. Without a link, a user has to manually re-derive "who's in this segment" by re-applying the same filters inside Companies/Contacts when building a campaign — the segment definition is write-only.

**Acceptance criteria for a future fix:**
- [ ] From a Segment's detail view, a user can see the live count of companies/contacts currently matching it.
- [ ] From that same view, a user can create a new campaign pre-populated with that segment's matching contacts as recipients, OR add that segment's contacts to an existing active campaign.
- [ ] If the segment's definition changes after a campaign was built from it, the campaign's recipient list does NOT silently change — campaigns operate on who matched at the time of adding (consistent with how `addCampaignRecipients` already works for a one-time add, not a live filter).
- [ ] Existing manual campaign-building (adding contacts individually, independent of any segment) continues to work unchanged — this is additive, not a replacement.

---

## 2. Seven intelligence modules have no hand-off into Campaigns

**Current state, confirmed in code:** `awards`, `matching`, `pipeline`, `procurement`, `signals`, `segments`, and `sources` are all real, working, independent modules — each surfaces companies/opportunities/contacts worth acting on, but none of them has a "send to campaign" or "add as recipient" action anywhere in their UI. Acting on something found in, say, Procurement means manually going to Companies/Contacts afterward and finding the same entity again.

**Why this matters:** this is the same structural gap as item 1, generalized — every one of these modules is a different way of finding "who should I reach out to," and all seven currently dead-end at "here's a list," with no path forward into actually contacting anyone.

**Acceptance criteria for a future fix:**
- [ ] Each of the 7 modules' list/detail views gets a consistent, reusable "Add to campaign" action (reusing whatever mechanism item 1 builds, rather than inventing 7 separate ones).
- [ ] The action requires the underlying company/contact to already be an approved Contact (don't bypass the existing approval workflow — a company surfaced by Procurement still needs a real, approved contact before it can receive email).
- [ ] If a module surfaces a company with no approved contact yet, the action should be disabled with a clear reason, not silently fail.
- [ ] Consider whether all 7 modules deserve this at once, or whether 1–2 (the ones users actually reach for before sending outreach) should ship first — this is a product sequencing call, not an engineering one, worth deciding explicitly rather than defaulting to "all or nothing."

---

## 3. Audit logging doesn't cover business-settings or mailbox-credential changes

**Current state, confirmed in code:** `insertAuditEvent` is called from `src/server/actions.ts`, `src/server/contacts/router.ts`, `src/server/jobs/pipeline.ts`, `src/server/jobs/runner.ts`, `src/server/scoring/rescore.ts`, `src/server/signals/gdelt.ts`, `src/server/tenders/router.ts`, and the company-export route — 8 call sites, a real and consistently-used pattern. `src/server/email-actions.ts` has **zero** `insertAuditEvent` calls — meaning mailbox creation/deletion, mailbox credential changes, domain changes, and business-settings edits (scoring weights, targeting config) are not in the audit trail at all, even though the actions themselves are correctly authorization-gated (admin-only where appropriate).

**Why this matters:** if a mailbox's credentials are ever changed and something goes wrong (wrong password stored, wrong SMTP host), or a business's targeting config changes and campaign quality shifts, there's currently no way to answer "who changed this, and when" — a real forensics/compliance gap, not a cosmetic one.

**Acceptance criteria for a future fix:**
- [ ] Every mutating action in `email-actions.ts` that doesn't already call `insertAuditEvent` does so: `createMailboxAction`, `deleteMailboxAction`, `updateMailboxLimitsAction`, `setMailboxStatusAction`, `addDomainAction`, and the business-settings-config update path (wherever scoring weights/targeting get saved — confirm the exact function once scheduled).
- [ ] The audit payload for credential-related actions must never include the actual secret value (mirroring how secrets are already never logged elsewhere in this codebase) — log that a credential was changed and by whom, not what it was changed to.
- [ ] This is the smallest of the three items here — likely genuinely minimal once scheduled (following the existing 8-call-site pattern exactly, no new audit infrastructure needed) — but still deliberately not done opportunistically during Phases 2B–2F, since "add audit logging" wasn't the specific item authorized for fixing, and touching `email-actions.ts` for an unrelated reason while two other fixes (suppression, this phase's analytics) were already landing there risked exactly the kind of bundled, hard-to-review change you asked to avoid.

---

## What's NOT in this backlog

Everything else from the Phase 2 register is either already fixed and deployed (Settings, Analytics, Inbox reply-suppression, Companies sort), prepared for review and awaiting a decision (bounce detection — Phase 2E), genuinely verified-safe (unsubscribe idempotency, brand isolation), or explicitly paused on your instruction (Inbox conversation-detail display issue, pending your browser evidence).
