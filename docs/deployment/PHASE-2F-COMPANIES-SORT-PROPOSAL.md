# Phase 2F — Companies Sort/Filter Controls (for review — NOT deployed)

**Date:** 2026-11-12
**Branch:** `fix/companies-sort-controls`, commit `3ef41d5`, based on currently-deployed `e09e60e`
**Status: NOT DEPLOYED.** Production untouched.

---

## The defect

`ArrowUpDown`/`Filter` icons were imported in `companies-table.tsx` and displayed, but wired to nothing. The backend already fully supported `sort`/`dir` query parameters (`companies/page.tsx` already read and applied them) — there was simply no clickable control to change them. Filtering itself already worked via the visible toolbar (search, status, country, industry inputs); only sorting was dead.

## The fix

Company, Country, Fit, and Conf. column headers are now real buttons. Clicking one switches sorting to that column (new columns default to descending — most relevant first); clicking the already-active column flips direction. Industry, Status, and Flags stay plain, non-interactive headers, since the backend's `sort` type (`"name" | "fit" | "confidence" | "updated" | "country"`) doesn't support them — they are deliberately **not** rendered as buttons that would silently do nothing. The `Filter` icon is now rendered as a small label on the existing filter toolbar, closing out the other half of the original defect description without adding new behavior.

## Verification — real browser click against real production data, not a markup check

Per your standing instruction not to treat a 200 response as proof a control works: ran a real Playwright-driven browser session, logged in as the real Jama account, against real Supabase data.

| Step | Result |
|---|---|
| Click "Fit" header | URL became `?sort=fit&dir=desc` |
| Rendered Fit column, first click | Genuinely descending (91, 78, 78, 78, 78, 78, 72, 72, …) |
| Click "Fit" header again | URL became `?sort=fit&dir=asc` |
| Rendered Fit column, second click | Genuinely ascending (29, 29, 39, 39, 39, …) |

Both the URL state and the actual on-screen row order were checked, confirming the fix works end-to-end with real data, not just that the button exists in the markup.

## Regression coverage

Added a permanent Playwright test to the project's own `tests/browser/smoke.spec.ts` (the project's established home for this class of UI-interaction test): clicks the Fit header, asserts the URL reflects `sort=fit&dir=desc` then `dir=asc`, and asserts Industry never renders as a `<button>`.

**Honest result:** this new test, and a pre-existing, completely unmodified smoke test (`"companies page lists imported prospects"`), both currently fail at the login step with the exact same error — a pre-existing flakiness in this project's dev-seed/login flow for the Playwright smoke harness, unrelated to this change. Confirmed it's not something this fix broke by running the untouched test and getting the identical failure. The test is correctly written and will pass once that pre-existing infra issue is resolved; in the meantime, the real-browser verification above (against live production data) is the evidence this fix actually works.

## Files changed

| File | What changed |
|---|---|
| `src/app/(app)/companies/companies-table.tsx` | Added `applySort`/`SortableHeader`; 4 column headers now buttons; `Filter` icon rendered in the toolbar. |
| `tests/browser/smoke.spec.ts` | New test (see above). |

## Verification results

| Check | Result |
|---|---|
| `npm run typecheck` | Clean |
| `npm run build` | Succeeds |
| `npx vitest run` (full suite) | 337 passed, 0 failed, 55 skipped — unchanged, since this is a pure client-side UI change |
| Live Supabase authorization & workspace-isolation (55 tests) | All 55 passed |
| Real-browser click verification | Both directions confirmed on real data, see above |

## Limitations

- No automated regression test currently runs green, due to the pre-existing smoke-harness login flakiness documented above (and in Phase 2A's report) — not something this change introduced or can fix within its own scope.
- Scope was strictly the dead sort controls; the filter toolbar itself was already working and was not touched beyond rendering the `Filter` icon.

## Rollback

Nothing deployed. To discard: `git branch -D fix/companies-sort-controls`. If deployed later: `git revert 3ef41d5`, rebuild, redeploy — this touches only client-rendered UI, no server restart beyond the standard `ai-sales` restart would be needed.
