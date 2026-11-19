# Phase 4 — Connect ICP Segments to real scoring ("Phase 2G" fix)

**Date:** 2026-11-19
**Branch:** `feature/icp-segment-scoring`
**Status: DEPLOYED and verified, 2026-11-19.** No migration needed. `ai-sales` restarted (101→102, new pid 2192323); `ai-sales-mailer` restarted (17→18, new pid 2192383, 65s kill-timeout) as part of the same batched deploy, though this fix doesn't touch any mailer-path code. HTTP 200, BUILD_ID confirmed, no new errors. The four unrelated PM2 processes (`soley-b2b`, `yiwu-wax`, `zhixin`, `huanda-shop`) were untouched.

## What this closes

Named directly in the user's own master brief ("Pay particular attention to the previously identified Phase 2G issue: ICP segments and campaign targeting were not properly connected") and found independently four days earlier during a full audit of this app against a 7-stage sales-pipeline goal: the Segments page (`/segments`) is a fully built feature — name, description, countries, industries, buyer profiles, product categories, exclusion criteria, per-segment scoring weights — that scoring never actually read. Creating or editing a segment had zero effect on anything. The database already had the right column for this (`qualification_scores.icp_segment_id`, a real foreign key) — it was just always written as `null`.

## What changed

- **`computeFitScore()`** (`src/server/scoring/fitScore.ts`) now accepts an optional `segment`. When given, the industry/buyer-role/geography dimensions use the segment's own `industries`/`buyerProfiles`/`countries` instead of the brand's default targeting — **per field**, so a segment that only narrows industries still falls back to the brand's own countries rather than suddenly matching nothing. A segment's `productCategories` add to the sourcing-relevance signal; its `exclusionCriteria` gate the score the same way the brand's own negative keywords already do; its `scoringWeights`, when set, override the brand's default weights. Omitting `segment` entirely (every existing caller, until this change) is byte-for-byte unchanged behavior.
- **Discovery** (`/discovery`): the job form has a new "Target segment (optional)" dropdown. Picking one means every candidate in that job is scored against the segment's own definition, and the resulting qualification-history row is tagged with the real segment id instead of `null`. The job-history table shows which segment (if any) a job targeted. The server action verifies the segment actually belongs to the caller's own brand before trusting it (a hidden field can't be used to probe another brand's segment ids).
- **`rescoreBrand()`** (brand-wide rescore when scoring config changes): a company that was previously scored against a segment keeps being scored against that same segment on rescore, instead of silently reverting to the generic brand-wide score.

## Testing

- `tests/unit/scoring.test.ts`: 8 new tests proving each mechanism in isolation with minimal synthetic fixtures (not muddied by the real brands' broad keyword lists) — segment override changes the score, per-field fallback to brand defaults, segment countries replace (not merge with) the brand's, segment weights override brand weights, segment exclusions gate the score, segment product categories boost sourcing, and omitting `segment` is provably identical to today's behavior.
- `tests/integration/icp-segment-scoring.test.ts` (new, 4 tests): end-to-end through the real discovery pipeline (`runDiscoveryJob`) and `rescoreBrand` — a candidate that doesn't match the brand's own targeting still gets discovered and correctly tagged when a segment is targeted; the same job with no segment tags `null` as before; a rescore preserves the segment tag; a segment from another brand is invisible to this brand's lookup (what the action's ownership check relies on).
- Full suite: 436/436 passing. `npm run typecheck` and `npm run build` both clean.
- Real browser verification: logged in as Soley B2B, created a real "Water testing laboratories" segment, selected it in the Discovery form, queued and ran a real job against a CSV candidate whose industry ("water testing laboratory") isn't in Soley's broad industry list, confirmed the job history shows "segment: Water testing laboratori…", ran the job via the real "Run next job now" button, and confirmed the resulting company appears on the real Companies page with a real fit score.

## Deployment note for when approved

No schema/migration needed — `icp_segment_id` already existed on `qualification_scores` and `filters` on `discovery_jobs` is a flexible JSON column, so the new `icpSegmentId` field just rides along in the existing shape. Touches discovery/scoring code and the Discovery page only — not read by `ai-sales-mailer`, so only `ai-sales` (web) needs restarting.
