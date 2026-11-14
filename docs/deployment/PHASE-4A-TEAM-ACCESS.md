# Phase 4A — Team & Access (user management)

**Date:** 2026-11-14
**Deployed commit:** merge of `feature/phase4-user-management` into the deployment branch.
**Status: DEPLOYED and verified, 2026-11-14.** `ai-sales` restarted once (88→89); every other PM2 process unchanged — `ai-sales-mailer` deliberately not restarted, since nothing it runs calls any of the changed code. No new errors since restart.

## What this closes

Item #5 from the outstanding list: there was no UI for managing who has access to a business — only direct database edits. New admin-only page at Settings → Team & Access:
- Add a person by email (new account with a password you set, or add an existing user from elsewhere in the app to this business too).
- Change anyone's role.
- Remove someone from this business only — never affects their access to any other business they belong to.
- A business can never be left with zero admins — enforced server-side on both the role-change and remove paths, not just hidden in the UI.

## A real bug found and fixed along the way

`createUser`'s Supabase implementation only ever inserted a `profiles` row — it never created an actual Supabase Auth identity, so a user "created" that way could never sign in. The only existing caller was `dev-seed.ts` (sqlite-only, so this never ran in production), but a user-management page absolutely does need this to work for real. Fixed by calling the real Supabase Auth admin API (`auth.admin.createUser`) — the repository already holds a service-role client capable of this — matching the one existing script that already did this correctly (`scripts/supabase-dev-user.ts`).

## Testing

- Unit/integration: 5 new tests in `tests/integration/team-access.test.ts` — real findable hashed-password account creation, adding an existing user without touching their other-brand membership, the last-admin guard on both role-change and removal, and that removing someone from one brand never touches another. Full suite: 361/361 passing.
- Real browser, full real flow: added a brand-new person through the actual page, **logged out and logged back in as that brand-new account** to prove it genuinely works (not just that the database row exists), logged back in as admin, confirmed the last-admin guard refuses correctly, then removed a real test account and confirmed it both in the rendered table and directly in the database.
- One investigation dead-end during testing, resolved and noted for honesty: a page-wide text search in the test script found a stray match for the removed person's name after removal and looked like a bug — turned out to be text inside an inert Next.js hydration data blob embedded in the page's `<script>` tags (the serialized initial props, present in every React Server Components page, never visible or used after hydration), not the actual rendered table. Confirmed by reading the real table's HTML directly, which was correct the whole time.

## Known limitation, stated on the page itself

A brand-new person's email must also be added to the server's `AUTHORIZED_EMAILS` allow-list before they can sign in — that's server configuration (a `.env.local` edit + restart), not something this page can self-serve. The page shows a clear note about this whenever the allow-list is active.
