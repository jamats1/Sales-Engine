# Phase 4N — Make sure each workspace is independent

**Date:** 2026-11-15
**Branch:** `feature/phase4-workspace-isolation`
**Status: DEPLOYED and verified, 2026-11-15.** No migration needed. `ai-sales` restarted (100→101, new pid 1782278); `ai-sales-mailer` restarted (16→17, new pid 1782373, 65s kill-timeout) since it shares the same source tree even though this fix doesn't touch any mailer-path logic. HTTP 200, BUILD_ID confirmed, no new errors; the four unrelated PM2 processes (`soley-b2b`, `yiwu-wax`, `zhixin`, `huanda-shop`) were untouched (same pids/restart counts before and after). Checked real production data for the supplier-registration-relevance fix (Bug 2): both real brands currently have zero rows in `supplier_registration_brand_relevance` (feature not yet used in production), so there was nothing to clean up — it will behave correctly from the first real use.

## What this closes

User asked directly, after the Phase 4M tender-relevance fix: "make sure each workspace is independent." A dedicated audit of the whole app's brand-isolation logic (beyond the tenders page already fixed) found three real bugs, all closed here.

## Bug 1 (severe) — one business's admin could edit, rewrite, or deactivate ANY other business

Every Business Management action (`src/server/business-actions.ts`) checked `ctx.brand.role === "admin"` — the caller's role in whichever business happened to be **active in their own session** — instead of checking their role in the **specific business the action targets**, which always arrives separately as a `brandId` (a hidden form field or direct argument). Since the Business Management list page (`src/app/(app)/settings/businesses/page.tsx`) rendered a working "Manage" link to *every* business on the platform for any admin, and the detail page (`.../[id]/page.tsx`) didn't check which business `id` belonged to either, an admin of Business A really could open, edit, rewrite the scoring config of, or deactivate Business B.

Fixed:
- `requireBusinessAdmin()` now takes the target `brandId` and checks the caller's membership/role in *that* business (mirrors the pattern `switchBrandAction` already used for the same reason). Applied to `updateBusinessBasicsAction`, `updateBusinessProfileAction`, `setBusinessActiveAction`.
- The Business Management list page now only lists — and only shows real "Manage" links for — businesses the viewer actually belongs to (`ctx.brands`, not the global `repo.listBrands()`).
- The detail page now checks membership in the specific business `id` in the URL; a non-member gets a plain 404, same as a nonexistent id, so the page never confirms which ids are real to someone outside them.

## Bug 2 (moderate) — supplier registration opportunities had the tenders bug too

`listRegistrationOpportunities` had the exact same gap already fixed for tenders in Phase 4M: a relevance row is kept for every opportunity ever checked against a brand's profile, including genuine non-matches (`relevance = null`, "never surfaced as an opportunity"), and the brand-scoped query never excluded those. Fixed identically in both drivers (`sqlite.ts`, `supabase.ts`).

A second, unrelated bug found in the same code while fixing this: the SQLite driver's result mapping read a column named `relevance` that doesn't exist on the query (the real aliased column is `br_relevance`) — so every opportunity's relevance info returned by this driver was always blanked to `null`, regardless of the real stored value. Only affects the SQLite driver (local/dev/test); production runs on Supabase, whose driver builds this correctly from the embedded relation. Fixed the field name.

## Bug 3 (moderate) — suppression removal had no brand check (IDOR)

`removeSuppression` took only an `id`, with no brand check at all — any admin could delete *any other brand's* suppression row (an email that bounced, complained, or unsubscribed from a different business's campaigns), silently re-enabling outreach to that contact. Added a `brandId` parameter to the `Repository` interface and both drivers; the delete is now scoped to `id AND brand_id`. The calling action now passes the caller's own active brand.

## Testing

- Full suite: 418/418 passing (410 baseline + 2 existing tests rewritten because they had encoded the Bug 2 behavior as "expected," matching the exact same situation from Phase 4M + 6 new tests).
- New `tests/integration/workspace-isolation.test.ts` (6 tests): calls the real exported Server Action functions (not mocked) with a session mocked to a Soley-only admin — proves `updateBusinessBasicsAction`/`updateBusinessProfileAction`/`setBusinessActiveAction` all reject a Huanda-targeted call and leave Huanda's data untouched, while the same admin can still manage their own (Soley) business; proves `repo.removeSuppression`/`removeSuppressionAction` cannot delete another brand's suppression row.
- Real HTTP verification against an isolated build + sqlite DB (built, started, logged in via the real `/api/auth/login` route as a Soley-only admin, no mocks):
  - `/settings/businesses` → "Businesses (1)" — only Soley, no link to Huanda.
  - `/settings/businesses/<huanda-id>` (typed directly) → real 404, not the edit form.
  - `/settings/businesses/<soley-id>` (own business, control) → works normally, real edit form.
- `npm run typecheck` and `npm run build` both clean.

## Deployment note for when approved

Touches `business-actions.ts` (web only, not mailer), the two registration-opportunities drivers (web only), and the suppression-removal path (`email-actions.ts` + both email drivers — read at send-time by the mailer too, but this change only narrows a *delete* path, so `ai-sales-mailer` doesn't need restarting for correctness, though it will pick up the change on its next natural restart regardless). No schema/migration change.
