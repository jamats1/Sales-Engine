# AI Sales OS

Multi-brand B2B prospecting + outreach platform (Soley B2B, Huanda Shop, Beauty nBlack
planned). Live in production at sales.huanda.shop, deployed via `app/scripts/deploy.sh`.

- Code lives under `app/` (Next.js). Don't assume repo-root == app-root.
- `releases/` at repo root is 12GB+ of old pre-work snapshots — gitignored, never read
  it for current state, never add to it.
- Full architecture, schema, AI design, UI system, testing, deployment, and roadmap
  details live in `docs/architecture/`, `docs/product/`, `docs/ux/`, `docs/development/`,
  and `docs/roadmap/` — read the one file that matches the current task, not all of them.
  They were written 2026-12-01 against a real code audit (commit `206e11e`); re-verify
  anything load-bearing against live code if it's been a while.
- `docs/deployment/*.md` already has 35+ per-change phase reports, written right after
  each change shipped — check there before assuming something isn't built. Keep writing
  one after each future change; don't retroactively consolidate them.
- Test suite: `npm test` (vitest, ~75 files across unit/integration/e2e) +
  `npm run test:browser` (Playwright, builds first). Don't run the full suite for a
  small, scoped edit — run the specific file/module's tests and save the full suite for
  pre-deploy checkpoints. See `docs/development/TOKEN_AND_COST_OPTIMIZATION.md`.
- Known safety rule: test/demo campaigns never send to real external prospects —
  internal mailboxes only.
- The database layer has two complete implementations (SQLite for tests, Supabase for
  production) behind one `Repository` interface — a change to one must be mirrored in
  the other, or dev/prod will silently diverge. This is tracked as a known architectural
  debt item (`docs/architecture/CURRENT_STATE_ARCHITECTURE.md`), not something to "fix"
  incidentally while doing unrelated work.
