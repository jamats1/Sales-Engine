# Phase 4 — ui-sdk setup

**Date:** 2026-11-19
**Branch:** `feature/ui-sdk-setup`
**Status: DEPLOYED and verified, 2026-11-19.** No migration needed.

## What this is

Installed `@ui-sdk/react` + `@ui-sdk/core` (shadcn's new headless UI SDK, currently beta) and its setup skill per request, as infrastructure for future UI work — not wired into any page yet. `AGENTS.md` points future work at the package's own docs/skill.

## What changed

- `@ui-sdk/react` + `@ui-sdk/core` added to `package.json`.
- `@ui-sdk/core/web.css` imported in `globals.css`, after the three `@tailwind` directives (this project is on Tailwind v3, not v4's CSS-first syntax the setup instructions assumed — adapted to the same real goal: ui-sdk's styles load after Tailwind's base reset).
- `AGENTS.md` added with the pointer to ui-sdk's own docs.
- The `ui-sdk` skill installed from `vercel-labs/ui` via `npx skills@latest`.

## Testing

Verified `npm run build`/`typecheck` clean, and visually checked the login and dashboard pages after the CSS change (real browser, real screenshots) — no visual regression, no new console errors.

## Deployment note

Pure setup — no behavior changes anywhere yet (nothing imports `@ui-sdk/react` in application code; the CSS import is inert since nothing uses ui-sdk's classes/data-attributes yet). Deployed as part of the same batch as the ICP-segment-scoring and campaign-auto-pause fixes (`ai-sales` restart 101→102, pid 2192323; `ai-sales-mailer` restart 17→18, pid 2192383). One extra step this phase needed that the others didn't: the two new packages were only installed in this feature's own isolated worktree's `node_modules` — `npm install` had to be run again, once in the final deploy candidate and once directly in the live `app/` directory, to get them into the real, shared `node_modules` both the candidate build and the live server actually use.
