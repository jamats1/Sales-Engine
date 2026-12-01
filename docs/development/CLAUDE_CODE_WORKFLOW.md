# Claude Code Workflow — AI Sales OS

2026-12-01. This repo has no project-level `CLAUDE.md` today (confirmed absent) — only a global one at `~/.claude/CLAUDE.md` (user-level: 3rd-grade-explanation style, "test as we go," no coding background) and a project-scoped skill at `app/.claude/skills/ui-sdk` for the `@ui-sdk/*` component library. Every session currently re-derives this project's shape from scratch or from session memory. That's the actual inefficiency Part 8.1 is asking to fix.

## Recommended project CLAUDE.md (new file: `app/CLAUDE.md` or repo-root `CLAUDE.md` — root is more consistent with where `docs/`, `scripts/`, `releases/` already sit)

Keep it short — a session should be able to read it in a few seconds, not relearn the architecture every time. Suggested contents, nothing more:

```markdown
# AI Sales OS

Multi-brand B2B prospecting + outreach platform (Soley B2B, Huanda Shop, Beauty nBlack
planned). Live in production at sales.huanda.shop, deployed via `app/scripts/deploy.sh`.

- Code lives under `app/` (Next.js). Don't assume repo-root == app-root.
- `releases/` at repo root is 12GB+ of old pre-work snapshots — gitignored, never read
  it for current state, never add to it.
- Full architecture, schema, AI design, UI system, testing, deployment, and security
  details live in docs/architecture/*.md and docs/development/*.md — read the one file
  that matches the current task, not all of them.
- Test suite: `npm test` (vitest, ~75 files across unit/integration/e2e) +
  `npm run test:browser` (Playwright, builds first). Integration tests hit a real
  driver — see docs/development/TOKEN_AND_COST_OPTIMIZATION.md before reaching for the
  full suite on a small change.
- Known safety rule: test/demo campaigns never send to real external prospects —
  internal mailboxes only (see docs if this needs re-deriving).
```

That's deliberately thin. Everything else below is *reference* docs a session loads on demand, not standing context.

## Recommended focused reference docs (split out, not all loaded every session)

| Doc | Loaded when the task touches... |
|---|---|
| `docs/architecture/CURRENT_STATE_ARCHITECTURE.md` | any "what already exists" question |
| `docs/architecture/DATABASE_AND_DOMAIN_MODEL.md` | schema, migrations, RLS, entity relationships |
| `docs/architecture/AI_AND_AGENT_ARCHITECTURE.md` | AI provider work, prompt changes, classification/scoring logic |
| `docs/product/FINAL_PRODUCT_REQUIREMENTS.md` + `PRODUCT_GAP_ANALYSIS.md` | roadmap/prioritization conversations |
| `docs/ux/*.md` | any UI work |
| `docs/development/*.md` (this set) | meta-questions about how to work on this repo efficiently |
| `docs/deployment/*.md` (existing phase reports) | anything touching deploy/rollback — these are already written per-change and should keep being written that way; don't retroactively consolidate them, they're a good incremental record |

This mirrors how the global `project-bootstrap` skill (already installed, see `SKILLS_AND_SUBAGENTS_PLAN.md`) is written to behave: read `CLAUDE.md` + a handover note + git status first, pull in a specific reference doc only once the task is known — not the whole architecture on every session start.

## One real, observed inefficiency pattern in this repo specifically

`docs/deployment/` already has 35+ per-phase reports, each written right after a change shipped — this is a *good* pattern (see steward/ship-style workflows) and should continue. The gap isn't there — it's that nothing one level up (an index, or this CLAUDE.md) tells a new session those reports exist and are trustworthy, so a session has historically re-derived "is X built" by reading code from scratch rather than checking a 2-sentence phase report first. The project-bootstrap skill checking a short `CLAUDE.md` first is the fix; it doesn't need all 35 reports summarized into it, just a pointer that they exist and where.
