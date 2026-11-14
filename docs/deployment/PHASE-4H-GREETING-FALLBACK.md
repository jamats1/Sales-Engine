# Phase 4H — Never greet a real company by its department inbox name

**Date:** 2026-11-14
**Candidate branch:** `feature/phase4-greeting-fallback`, built and tested in isolated worktree `releases/phase4-greeting-fallback/app`.
**Status: NOT DEPLOYED.** Built, tested, and verified in isolation only. Production untouched.

## What this closes

Caught live while previewing Huanda Shop's first real campaign (not a pre-existing outstanding item — found during today's hands-on setup): of the 15 real approved Huanda contacts, 11 are generic department inboxes the `team_page` research tool found (`trade@`, `suppliers@`, `dpo@`, plus non-English ones like `kundservice@`/`foretagskund@`/`vieprivee@`) — not real people. `{{first_name}}` was naively using the first word of whatever landed in `contact.fullName`, so a real send would have greeted real companies with "Hi Trade," / "Hi Kundservice,".

`team-page.ts` already tags *some* of these `"(role address)"` at discovery time via a `GENERIC_LOCALS` keyword list, but that list only covers common English words and missed most of what showed up in real data — it has no way to know Swedish or French words for "customer service"/"private sale".

## What changed

New `resolveFirstName()` in `send.ts`: a real person's name is always two-plus words; an email-local-part-derived one never is, in any language. Falls back to a neutral "Hi there," instead of either fabricating a name or leaving a raw `{{first_name}}` showing. No change to the discovery-time `GENERIC_LOCALS` tagging — that's a separate, narrower concern this didn't need to touch to fix the greeting.

## Testing

4 new unit tests (real two-word names, single-token role-derived names in English and non-English, the scraper's own explicit tag, and the no-name-at-all case never fabricating) — full suite 398/398, zero regressions. Verified directly against the real data this was caught on: re-ran a preview against all 15 of Huanda's actual real approved contacts — the 4 real named people now correctly keep their real first name, all 11 generic-inbox ones now get "Hi there,".

## Deployment note for when approved

Touches `send.ts`, which `ai-sales-mailer` runs for every real campaign send — **both** `ai-sales` and `ai-sales-mailer` need restarting this time, unlike the last two Phase 4 fixes. No schema/migration change.
