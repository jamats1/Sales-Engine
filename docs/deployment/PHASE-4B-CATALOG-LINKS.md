# Phase 4B — Catalog-link selection by prospect industry

**Date:** 2026-11-14
**Deployed commit:** merge of `feature/phase4-catalog-links` into the deployment branch.
**Status: DEPLOYED and verified, 2026-11-14.** Additive migration (`supabase/migrations/0016_catalog_links.sql` — one new table, nothing existing touched; confirmed table absent before, present with all 4 RLS policies after) applied before the code deploy. Both `ai-sales` (89→90) and `ai-sales-mailer` (11→12) restarted — unlike Phase 4A, this one does touch code the mailer actually runs (`send.ts`/`guards.ts`), confirmed 0 due recipients before stopping it so nothing was mid-send. Every other PM2 process unchanged. No new errors since restart.

## What this closes

Item #6: Amber's (or any business's) campaign messages had no way to pick which catalog link goes to which kind of buyer — confirmed absent in the original review as "a plain text/URL field only." New admin page at Settings → Catalog Links, and a new `{{catalog_url}}` template variable in the sequence editor, resolved per recipient by matching their industry against each catalog's tag (loose match, punctuation/spacing-insensitive), falling back to whichever catalog is marked default, left untouched if nothing resolves — same "never fabricate" rule every other variable already follows.

## Testing

6 new tests (industry-tag matching incl. a punctuation/spacing mismatch case, default fallback, no-catalogs-configured, brand isolation, admin-only guard on create/delete) — full suite 367/367 passing. Verified for real through the UI: added two catalogs, confirmed the sequence editor's hint named both by their real labels/tags, removed both, confirmed on a fresh page load they were genuinely gone from the database.

Full detail in the commit message (`d430ebd` and its merge).
