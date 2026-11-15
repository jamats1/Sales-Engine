# Phase 4 — Fix the inbox header overlap

**Date:** 2026-11-15
**Branch:** `feature/phase4-inbox-header-layout`
**Status: DEPLOYED and verified, 2026-11-15.** No migration needed. `ai-sales` restarted (100→101, new pid 1782278); `ai-sales-mailer` was also restarted as part of the same batched deploy (16→17) though this fix doesn't touch any mailer-path code. HTTP 200, BUILD_ID confirmed, no new errors. The four unrelated PM2 processes were untouched.

## What was reported

Screenshot showed the "All campaigns" dropdown extending outside the conversation sidebar, and the Open/Archived tabs overlapping the selected contact's name and details in the message panel.

## Root cause

Two separate, real CSS layout bugs, both the same underlying CSS fact: **a flex item's automatic minimum width defaults to its content's size, not 0** — `min-width: 0` has to be set explicitly to let an item shrink below that.

1. **Sidebar dropdown overflow.** The campaign `<select>` shared a flex row with the Open/Archived tabs via `flex-1`, with no `min-width: 0`. A long campaign name's native `<select>` sizing could force that row — and the whole 340px sidebar slot one level up — wider than intended, spilling into the message panel beside it.
2. **Contact header overlap.** Separately, the detail panel's contact title (`Senior Procurement and Supply Chain Manager`) had `shrink-0` — measured directly in dev tools at 1024px width: its container had correctly shrunk to 61px, but the `shrink-0` span inside refused to shrink at all and rendered at its full 277px natural width instead, overflowing straight into the Lead data/Star/Archive buttons next to it. On a narrow (mobile) screen, the opposite problem showed up once that was fixed: with the back-button, avatar, and all three action buttons all `shrink-0`, there wasn't room left for a readable name at all — it measured out at a literal 0px wide.

## What changed

- **`conversation-filters.tsx`**: the campaign `<select>` is `w-full` instead of `flex-1`, no longer competing for space in a shared row.
- **`conversation-list.tsx`**: the sidebar header is now three separate full-width rows — campaign dropdown, then Open/Archived tabs, then search — instead of cramming the dropdown and tabs onto one row. A block-level `<select>` at full width just clips its own closed-state text regardless of how long the selected campaign's name is.
- **`responsive-shell.tsx`**: added `overflow-hidden` to both the sidebar and detail-panel wrapper divs — a backstop, not the fix itself, so nothing can ever visibly spill between panels however it happens.
- **`conversation-detail.tsx`**: the contact name, title, and company badge now use `min-w-0` + `truncate` instead of `shrink-0`, so they clip to an ellipsis instead of overflowing when space is tight. The trailing Lead data/lead-temp/Star/Archive cluster is grouped into one `shrink-0` block. The header row itself is `flex-wrap` with a `min-w-[140px]` floor on the name/details block — on a wide screen everything stays on one line exactly as before; on a narrow screen (mobile, or a long name at ~1024px), the action-button cluster wraps to its own row below instead of forcing the name down to nothing or overlapping it.

No z-index tricks, no arbitrary offsets, no overflow-clipping used as the actual fix — `overflow-hidden` is used only as a defensive backstop alongside the real structural changes above.

## Testing

- Full suite: 412/412 passing. `npm run typecheck` and `npm run build` both clean. (No new automated tests — this is a layout/CSS fix with no new logic branches; verified instead by real rendering, below.)
- Seeded a real campaign with a deliberately long name ("Q4 International Industrial Procurement and Heavy Equipment Outreach Campaign — East & Southern Africa Expansion") and a contact with a long name, title, and company ("Thandiwe Nomvula Mahlangu-Dlamini," "Senior Procurement and Supply Chain Manager," "Nkosi Mining & Industrial Storage Equipment Distribution (Pty) Ltd") in an isolated build, and verified the rendered inbox over real HTTP + a real Playwright browser session at 1440px, 1024px, and 390px (mobile) — both with the long campaign selected and unselected:
  - The campaign dropdown, Open/Archived tabs, and search field stay entirely inside the sidebar at every width, including with the long name actually selected.
  - The contact's name/title/company truncate cleanly in the message panel header, never overlapping the Lead data/Star/Archive buttons, at any width.
  - At 1024px (a squeeze point found during testing), the full name/title now display without truncation and the action buttons wrap to their own row below, rather than either cramming or overlapping.
  - Sidebar and message-thread scrolling remained independent; nothing was hidden beneath either header.
- Caught and fixed a real regression mid-fix: the first version of the name/title/company fix (plain `min-w-0`/`truncate` without the `flex-wrap` + width-floor restructure) worked at 1440px and 1024px but still collapsed the name to 0px wide at mobile width — found via direct `getBoundingClientRect()` measurement in a real browser, not just a screenshot glance, before landing on the final `flex-wrap` approach.

## Deployment note for when approved

Pure frontend layout change — `src/app/(app)/inbox/*.tsx` only (no server/database/mailer code touched). `/sent` reuses the same shared components, so it gets the same fix automatically. No schema/migration change. Only `ai-sales` (web) needs restarting; `ai-sales-mailer` is unaffected.
