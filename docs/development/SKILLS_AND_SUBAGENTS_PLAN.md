# Skills & Subagents Plan — AI Sales OS

2026-12-01. Scoped against what's *already* installed globally today (see below) — this doc only proposes what's worth adding specifically for this project, not a restatement of global capability. Per the audit's own rule: recommendations only, nothing installed as part of this pass.

## Already covered globally — don't rebuild these for this project

- **project-bootstrap, session-handover, skill-orchestrator, verification** — 4 custom global skills, confirmed loaded. These already give any project (including this one) session-start orientation, a handover-note convention, a "check before installing" gate, and a pre-"done" checklist. This repo doesn't need its own versions of these.
- **SkillSpector** — installed, registered as an MCP server, used by skill-orchestrator as a mandatory scan gate before any new third-party skill. Satisfies Part 9's "do not recommend tools merely because popular" by actually verifying before adding.
- **Superpowers** — general coding/debugging/TDD skill library, no project-specific wiring needed.
- **Ponytail** — general lean-code nudge, applies repo-wide automatically, nothing to configure per-project.
- **Claude-Mem** — general session-memory capture, applies globally; not a reason to build a project-specific memory skill.

## Recommended for this project specifically

Evaluated against the spec's 12 candidate skill areas. Most of the 12 are either too generic (already covered by general coding ability + the global skills above) or too narrow to justify a dedicated skill file. Three are worth it because this repo has real, non-obvious domain shape that a generic approach would get wrong:

### 1. `ai-sales-schema-audit` (worth building)
- **Purpose:** answer "does X table/field/RLS policy exist and what's its real shape" without re-deriving it from migrations every time.
- **Inputs:** a table/entity name or feature area.
- **Workflow:** read `docs/architecture/DATABASE_AND_DOMAIN_MODEL.md` first (once Stream A produces it); fall back to grepping `src/server/db/supabase.ts`, `src/server/db/types.ts`, and `supabase/` migrations directly if the doc is stale.
- **Output:** the real current schema for that entity, flagged stale-doc vs. fresh-grep.
- **Why worth it:** this repo's db layer has both a SQLite driver (tests) and a Supabase driver (prod) — a generic "just read the schema" approach risks reading the wrong one. Worth encoding that trap once.

### 2. `ai-sales-campaign-domain` (worth building)
- **Purpose:** keep campaign/sequence/suppression/bounce logic changes consistent with the real state-machine (campaign.status, lifecycle-phase label, suppression precedence, dailyLimit enforcement) instead of a session re-learning it from `send.ts` cold every time.
- **Inputs:** the specific campaign-lifecycle change being made.
- **Workflow:** points at the real files (`send.ts`, `lifecycle-label.ts`, `optimize.ts`) and states the known traps (e.g. `campaign.status` itself is a single `"active"` covering both sending and listening — a computed label was added on top rather than changing the real enum, per prior work. A new change that assumes a distinct "Archived" status will be wrong).
- **Why worth it:** this is exactly the kind of domain-specific trap Part 8's "repeatedly investigating existing functionality" problem describes — it's been re-derived before and is non-obvious from the code alone.

### 3. `ai-sales-deploy-safety` (worth building)
- **Purpose:** encode the real deploy/rollback contract (`app/scripts/deploy.sh`: snapshot → build → health-check → auto-rollback; PM2 runs `ai-sales` and `ai-sales-mailer` as separate processes; a change to mailer-reachable code needs the mailer restarted too, a change that isn't reachable from `scripts/email-worker.ts` does not) so a session doesn't have to re-derive "do I need to restart the mailer" from scratch, or skip the question and get it wrong.
- **Inputs:** which files changed.
- **Workflow:** check whether changed files are reachable from `scripts/email-worker.ts`'s import graph; state restart scope explicitly before deploying.
- **Why worth it:** multiple past phase reports (`PHASE-3B`, `PHASE-4A`) show this exact reasoning being done by hand, correctly, each time — a skill makes it consistent instead of re-reasoned per change.

### Not worth building as dedicated skills (covered well enough by general ability + global skills)
Architecture exploration, backend development, frontend development, automated testing, security review, production debugging — these are all things a capable session already does well with the global `verification` skill and targeted reads; a dedicated skill file would mostly restate "read the relevant code and test it," which doesn't earn its token cost. UI/UX review is covered once `docs/ux/*.md` exists (reference doc, not a skill). AI integration work is covered once `docs/architecture/AI_AND_AGENT_ARCHITECTURE.md` exists.

## Subagents

Of the spec's 6 candidate subagent areas (backend architecture, frontend/UX, database/security, AI systems, testing/QA, documentation/review) — none are worth standing up as *persistent named subagents* for this project. The general-purpose agent + fresh forks already do this work well when a task is genuinely independent (this very audit is being run as 3 parallel forks split exactly along backend/UX/product-and-workflow lines, which is the natural split, not the spec's 6-way split). A fixed roster of 6 subagents risks exactly what Part 8.3 warns against — spawning agents for trivial tasks or along boundaries that don't match the actual work being split that day. Prefer ad-hoc forks scoped to the real independent workstreams of each specific task over a fixed subagent catalog.

## Part 9 — current Claude Code capability check

Confirmed installed and in use this session: Skills (global + this repo's `ui-sdk`), Subagents/forks, MCP (SkillSpector; also Stripe, Claude Docs, Google Drive connectors unrelated to this project), auto-memory (per-working-directory), Plan Mode (available, not required for this audit-only task), browser automation (Playwright already a dev dependency here — `npm run test:browser`; Claude-in-chrome also available globally). Hooks: none custom beyond what Ponytail/Claude-Mem themselves register (see this session's earlier plugin-hook audit). Worktrees: available via `EnterWorktree`, not currently used by this repo's workflow (deploy.sh uses snapshot-and-swap, not git worktrees, for rollback — a different mechanism, works fine, no need to convert it to worktrees). Computer Use / full automated code review (`/code-review`): available, not yet used specifically on this repo. No new installs recommended beyond the skills proposed above, consistent with the audit rule not to install anything during this pass.
