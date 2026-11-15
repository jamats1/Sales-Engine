# Phase 4M — Stop showing other brands' non-matching tenders

**Date:** 2026-11-15
**Candidate branch:** `feature/phase4-tender-relevance-filter`, built and tested in isolated worktree `releases/phase4-tender-relevance-filter/app`.
**Status: NOT DEPLOYED.** Built, tested, and verified in isolation only. Production untouched.

## What this closes

User-reported directly: "Huanda Shop, on procurement, still has some of the stuff like tenders... from Soley B2B... these are two different apps, and they should not share information."

Confirmed directly against real production data: Huanda's "Tenders" page was showing **20 tenders, 18 of which had `relevance = null` for Huanda** — explicitly *not a match* (things like "MECHANICAL EARTHMOVING OF EXCESS MATERIAL IN RIVERS," "PAVING OF SOLOMON MAHLANGU STREETS," a water-infrastructure study — all genuinely Soley's industrial/construction domain, nothing to do with Huanda's home-goods business).

## Root cause — not a brand-isolation bug, a missing filter

`tender_brand_relevance` rows were always correctly scoped by `brand_id` — this was never actual cross-brand data leakage at the schema level. The system's own code documents the real intent precisely: a relevance row is persisted for *every* tender a brand's keyword profile was ever checked against, including non-matches, specifically so the dashboard can later explain "why wasn't this relevant." `relevance.ts`'s own doc comment is explicit: `"null -> no match: NOT relevant, never surfaced as an opportunity."`

Both `listTenders` implementations (`sqlite.ts`, `supabase.ts`) correctly joined to `tender_brand_relevance` by `brand_id`, but never enforced the "never surfaced" part — so every brand's "Tenders" list silently included every tender ever checked against that brand's profile, matching or not. Checked all 3 real call sites (all on the Procurement page) — none have a legitimate reason to see null-relevance rows.

## What changed

Both drivers now unconditionally exclude `relevance IS NULL` rows whenever `brandId` is provided. Updated two existing tests that had encoded the buggy behavior as "expected" (asserting a null-relevance tender *was* returned) to assert the correct behavior instead.

## A smaller, separate issue found but not fixed here

`matchTender()`'s "low" relevance tier can trigger from 2+ generic modifier words alone (e.g. "supply and delivery," "period," "framework") with zero topical category match — producing a small number of low-confidence false positives even after this fix (e.g. a VMware licensing tender matching Soley's profile via modifiers only). This contradicts the `TenderKeywordProfile` interface's own comment ("words that raise confidence but never match alone"), but it's a much smaller, already low-confidence-labeled issue compared to the one this commit closes. Flagged for the user to decide whether it's worth a follow-up.

## Testing

Verified directly against real production data before and after: Huanda's query went from 20 tenders (18 non-matches) to the 2 it actually matches; Soley's dropped similarly to its real matches only. Also verified via a fresh real discovery run in an isolated build (2 tenders fetched, one storage-relevant and one civil/earthmoving — only the genuinely relevant one appeared on Huanda's real page), screenshotted. Full suite 409/409.

## Deployment note for when approved

Touches only the two repository drivers, used across the app — but `ai-sales-mailer` doesn't call `listTenders` at all, so it does not need restarting. No schema/migration change — existing `tender_brand_relevance` rows are untouched, this only changes which ones are returned.
