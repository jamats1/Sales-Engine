# Token & Cost Optimization — AI Sales OS

2026-12-01. Grounded in this repo's actual numbers, not generic advice.

## Development-time AI/token spend

**Real numbers from this repo:** 75 test files (26 unit, 48 integration, 1 vitest-e2e) plus a separate Playwright `test:browser` suite that runs a full `next build` first. `npm test` runs vitest across all of unit+integration+e2e in one shot — there's no scoped "just this file's tests" convention documented anywhere (no `test:watch`, no per-module script).

1. **Don't run the full 75-file suite after a small, scoped edit.** `npm run test:unit` or a direct `vitest run tests/unit/<file>` for the module actually touched; save the full `npm test` (and definitely `test:browser`, which rebuilds the whole app) for pre-deploy checkpoints — this already matches how `docs/deployment/*.md` phase reports describe verification being done (build → health-check, not unit-test-per-line), just worth stating as a standing rule rather than re-deciding it each time.
2. **The 48 integration tests are the expensive ones** (they almost certainly hit a real driver, not pure logic) — if a change is provably isolated to unit-testable logic (scoring math, a pure formatter), there's no reason to run integration tests at all for that change.
3. **`scripts/` has 20+ one-off verify-*/run-*/audit-* scripts** (`verify-migration.ts`, `verify-rerun.ts`, `audit-companies.ts`, `rescore-all.ts`, etc.) — these are already deterministic, non-AI scripts for exactly the kind of repetitive checks Part 8.4 asks to offload from AI reasoning. Good existing pattern; the recommendation is to keep defaulting to "is there already a script for this" before re-deriving a check by hand in a session, the same instinct `skill-orchestrator` (global skill) already encodes for external tools — apply it to this repo's own scripts too.
4. **KIE.ai calls are centralized** behind `src/server/ai/providers/kie.ts` + `registry.ts` (208 lines total, small) — this is good: it means a provider-level response cache or retry/fallback change (Part 4 of the full architecture ask) is a localized change, not a scattered one. Don't let future AI-feature work bypass the registry and call a provider directly from a route/action — that would undo this.
5. **Don't use AI reasoning for the deterministic stuff already identified in this and other streams' audits**: CSV/XLSX import validation, duplicate-email detection, dedupe precedence, send-rate/suppression checks — all already deterministic code per the product-requirements doc's evidence. Keep it that way; these are exactly what Part 8.4 warns against burning AI reasoning on.

## Production AI spend

This is the sharper finding: **there is currently no AI-cost-tracking code anywhere in `src/server/`** (confirmed via the product-gap-analysis pass — no `usage`/`cost` hits tied to AI calls specifically). That means:
- Dev-time and production AI spend are not just "not separated" — production spend isn't measured at all today.
- Before building the "development efficiency dashboard" Part 8.5 asks for, the more urgent half of that ask is a **production** AI-cost meter: every `kie.ts` call should record which business/campaign/feature triggered it and what it cost, going into the same place a future dashboard would read from. Building a dev-cost dashboard first, with production still unmeasured, would be solving the smaller problem.

## Recommended minimal dashboard scope (not a new service — a small addition to the existing analytics route)

Rather than a new standalone "development efficiency" system, extend `src/app/(app)/analytics` (already real) with:
- AI calls + cost, tagged by business and by calling feature (scoring/personalization/classification), sourced from a new thin wrapper around `registry.ts` rather than a parallel tracking system.
- This closes the production half of Part 8.5 as a real, usable feature (business owners can see AI spend per business) rather than only a developer-facing metric — more valuable for the actual cost of the number of files/screens this would otherwise require.
- Development-time metrics (tokens/tool-calls/rework per task) are better served by Claude-Mem's own work-view (already installed, already captures this) than by building a second bespoke system — reuse it rather than duplicating it.
