# Sprint 2 readiness plan — decision-makers, email enrichment, AI qualification

Prepared at the end of the validation pass (2026-11-09). **No sending anywhere in
Sprint 2.** Builds on the Sprint 0/1 foundation and the hardened fit-1.1.0 scorer.
Prerequisites still open at preparation time: Supabase provisioning + GitHub push
(credential handoffs — see the validation report).

## Scope (per PRD §4 Sprint 2 and backlog)

1. **Decision-maker discovery** — people per company.
   - New tables: `contacts` (company_id, full_name, role_title, seniority,
     department, source evidence link, confidence, consent-relevant origin),
     brand-scoped read via company membership (same RLS pattern as evidence).
   - Sources, in order of preference: company website team/about pages (polite
     fetcher already exists), Wikidata `P1037`/`P169` (director/CEO) where
     present, public business registries. Every contact row carries a source
     URL + observed-at timestamp — same evidence contract as companies.
   - Role relevance scoring: procurement / sourcing / category management /
     operations ranked above generic C-suite, per brand vocabulary.

2. **Verified business email enrichment** — no pattern-guess spam fuel.
   - Tiers of evidence: `published` (email literally on a public page) >
     `provider_verified` (lookup API with verification status) >
     `pattern_inferred` (mx + pattern, lowest confidence, clearly labelled).
   - Per-email fields: address, tier, verification status
     (`valid|risky|invalid|unknown`), verifier used, verified-at, source URL.
   - Acceptance: no email stored without a source row; `pattern_inferred`
     emails are display-only until verified; MX check implemented politely
     (DNS lookup only, no SMTP probing in Sprint 2).

3. **AI qualification** — complements, never replaces, the deterministic score.
   - Uses the existing `src/server/ai/` provider interface (Kimi/DeepSeek/none).
   - Input: stored evidence excerpts + company fields (no live browsing in v1).
   - Output: qualitative rationale, buyer-role assessment, ICP match
     (strong/possible/weak), and suggested disqualifiers — stored as
     `ai_qualification` alongside `score_explanation`, with model name and
     prompt/version for reproducibility.
   - Failure mode: provider error or missing key → deterministic-only scoring,
     job still succeeds (already the pipeline's degradation pattern).
   - The fit-1.1.0 gate stays the guardrail: AI output can route to review but
     cannot uncap a gated score without human approval.

## Data & preservation constraints

- All migrations additive (`0002_contacts.sql`, `0003_email_enrichment.sql`);
  no destructive changes to companies/evidence/audit tables.
- Both drivers (SQLite + Supabase) get the same schema; Supabase RLS policies
  for new tables follow the established membership pattern.
- Existing 153 companies, evidence rows, job results, and audit events are
  untouched; rescore stays idempotent and status-preserving.

## Test plan additions

- Unit: email-tier classification, role-ranking, AI-output schema validation.
- Integration: contact discovery pipeline on fixture pages; enrichment with a
  mocked verifier; AI qualification with a stub provider + degradation path.
- RLS: extend `rls.supabase.test.ts` — contacts/emails invisible cross-brand.
- Browser: extend smoke spec — contacts tab on company detail, AI rationale
  visible where present.

## Explicit non-goals for Sprint 2

- No email sending, sequences, warmup, or reply handling (Sprint 3/4).
- No purchasing of data lists.
- No scraping of sources that prohibit it (robots-aware fetcher stays).
