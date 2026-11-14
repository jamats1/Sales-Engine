# Phase 4F — Filter campaign recipients by which research tool found them

**Date:** 2026-11-14
**Deployed commit:** merge of `feature/phase4-research-filter` into the deployment branch.
**Status: DEPLOYED and verified, 2026-11-14.** No migration needed — this feature touches only display/filter logic on the Campaigns page, no schema change. `ai-sales` restarted (93→94, new pid 1473609); `ai-sales-mailer` was left untouched (code it runs was not changed) and stayed at pid 1460284/restarts=15 throughout. Every other PM2 process unchanged. `curl` to the live login page returned HTTP 200, `.next/BUILD_ID` matched the new build (`nDMrZhvjH8Bt3yj9CMcCO`), and the error log showed nothing beyond the routine SQLite experimental-feature notice.

## What this closes

Item #1 ("ICP Segments and the 7 research tools not connected to Campaigns") — scoped down to just the research-tool half, per an explicit decision: a research pass confirmed ICP Segments are pure CRUD today, never read by any matching/scoring/campaign code anywhere in the app (not even their own `icpSegmentId` link columns are ever set to a real value). Making a segment actually pick recipients would mean building a brand-new segment-matching engine from scratch — a separate, bigger piece of work, deferred for now.

The research-tool half was already within reach: `listContacts` already returns `discoveredBy` (which of the 7 tools found each contact), and `provider_settings` already stores a human-readable label for each tool. The campaign recipient picker (`AddRecipients`) just had no way to use either — one flat list of every approved contact, no filter.

## What changed

- Campaign detail page now also fetches `listProviderSettings()` and passes a `provider -> label` map, plus each contact's `discoveredBy`, into `AddRecipients`.
- `AddRecipients` gained a "Found by" dropdown ("All sources" + one option per source actually present among this brand's approved contacts, labeled with the real provider label, e.g. "Company website team/contact pages"). Picking one filters the checkbox list to just that source and shows "`N` of `M` shown". Selecting/adding recipients works exactly as before — this only changes which contacts are visible while picking.
- No schema change, no new repository method — reused existing data (`Contact.discoveredBy`, `ProviderSettings.label`).

## Testing

3 new tests locking in the data contract the UI depends on (`discoveredBy` survives `listContacts`, filtering by it isolates exactly the right contacts, every contact-discovery provider — `team_page`/`email_pattern`/`google_cse_contact`/`hunter` — has a non-empty label) — full suite 387/387 passing, zero regressions.

Verified for real in a browser against the built app: seeded one brand with 3 approved contacts from 3 different tools and a draft campaign, logged in as a real admin user, opened the campaign page, confirmed the dropdown listed the right options with real labels, filtered to one tool at a time and confirmed the exact right contact (and only that one) appeared each time with a correct "N of M shown" count, reset to "All sources" and confirmed all 3 reappeared, then — with the filter still applied — selected the one visible contact, clicked "Add selected", and confirmed it was added for real (recipient count went from 0 to 1, contact appeared in the recipient table as "pending"). Screenshots taken and reviewed, then cleaned up along with the seed script and throwaway database.

## Byproduct found during testing: a real stray-process leak (relevant to item #11)

While re-running the full test suite twice during this feature's own verification, `ps aux` showed a brand-new orphaned `next-server` process left behind after **each** run, on a random port, reparented to pid 1. Traced to `tests/e2e/http.e2e.test.ts`: it spawns its test server with `spawn(..., { shell: true })` and tears it down with `server.kill("SIGTERM")` in `afterAll` — that signal reaches the intermediate shell process only, never the actual `next-server` child the shell launched, so the shell dies and the server it started is simply abandoned. This has almost certainly been the real source of the stray-process accumulation noted earlier as "worth monitoring" (item #11), across every test run for the life of this engagement, not something tied to manual build/dev cycles as first suspected. Cleaned up the 5 processes this session's own test runs had just leaked (confirmed via `free -h` before/after: 3.6Gi → 3.1Gi used) — left the fix to the test file itself for the dedicated item #11 work, since it's out of this feature's scope.

## Deployment note for when approved

Touches only `campaigns/[id]/page.tsx` and `campaign-client.tsx` (both rendered by the `ai-sales` web process only) — `ai-sales-mailer` does not need restarting. No migration, no new Supabase Storage/table changes.
