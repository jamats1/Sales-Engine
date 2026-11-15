# Phase 4L — Fix misaligned, text-like Accept/Dismiss buttons

**Date:** 2026-11-15
**Deployed commit:** merge of `feature/phase4-button-polish` into the deployment branch.
**Status: DEPLOYED and verified, 2026-11-15.** No migration needed. `ai-sales` restarted (98→99, new pid 1697331); `ai-sales-mailer` left untouched. `curl` to the live login page returned HTTP 200, `.next/BUILD_ID` matched the new build, no new errors.

## What this closes

User-reported directly: the Accept button on the Procurement tender table "is like way way up there in the row," and more broadly, "the UI is not good... just looks like words, you don't know if you're supposed to click or not" — asking for a pass over every button.

## Root cause

Every other data table in the app uses the shared `.data-table` CSS class, which sets `align-middle` on every cell — that's why Contacts/Companies/Campaigns etc. already looked fine. Procurement's main Tenders table and Matching's two tables used a plain, hand-rolled `<table>` instead, so nothing overrode the row's own `align-top`, and the short single-line Accept/Dismiss cell sitting next to multi-line cells (tender title+ref, contact name+email, qualification dots) rendered pinned to the top of a visually tall row instead of centered.

## What changed

- Procurement's Tenders table and both of Matching's tables switched to `.data-table`, matching every other table in the app.
- Accept buttons: `ghost` variant (no border, no background — indistinguishable from plain text at rest) → `outline` + a green check icon, copying the exact pattern Contacts' Approve button already uses successfully (used as the reference, not a new invention).
- Dismiss buttons: added an X icon to the existing `ghost` variant.
- Removed a stray `align-top` class from Pipeline's and Signals' rows (those already use `.data-table`, so it was dead/contradictory code, not an active bug) and gave Pipeline's "Move" button the same icon treatment for consistency.
- No logic changed anywhere — purely markup/class changes, same server actions, same data.

## Testing

Full suite 409/409 (unaffected, as expected for a pure styling change). Verified for real in a browser: seeded 3 real tenders with relevance rows, confirmed the buttons now render clearly bordered and vertically centered against the full row height, clicked a real Accept button and confirmed the tender flipped to "accepted" and correctly dropped out of the Review queue (3→2), with the stat tile updating to match.

## Deployment note for when approved

Touches only page components rendered by `ai-sales` — `ai-sales-mailer` does not need restarting. No schema/migration change.
