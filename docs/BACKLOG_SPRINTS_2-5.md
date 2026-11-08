# Backlog — Sprints 2–5 (per PRD v2.0)

Everything below is deliberately **not built** in Sprint 0/1. Order follows the
PRD implementation sequence; each item lists its dependencies and acceptance
criteria. Do not start Sprint 2 until the Sprint 1 sign-off items at the bottom
are closed.

## Sprint 2 — Contact discovery & AI qualification

- **Email finding** (pattern guess + provider lookup, e.g. Hunter-style or MX
  probing) with per-email evidence rows and confidence. Acceptance: no email
  stored without a source; verification status (`valid|risky|invalid|unknown`)
  tracked separately from discovery.
- **AI qualification** via the `src/server/ai/` provider interface (Kimi or
  DeepSeek): qualitative fit rationale + ICP match, stored alongside the
  deterministic score (never replacing it). Acceptance: every AI claim cites
  the input evidence; provider failure degrades to deterministic-only scoring.
- **Playwright smoke tests** for login → import → review → export.
- **Live Supabase validation**: apply migration, run RLS tests
  (`supabase test db`), seed both brands, switch `DATABASE_DRIVER=supabase`
  in staging.

## Sprint 3 — Outreach foundation

- Contact management UI (people per company, role/seniority tags).
- Sequence templates per brand (no sending yet): draft generation with
  merge fields, preview, and human approval state.
- Deliverability groundwork: domain auth checklist (SPF/DKIM/DMARC) page,
  mailbox inventory model, warmup plan documented — **still no sending**.

## Sprint 4 — Sending & reply handling

- Transactional sending via a reputable ESP (e.g. Resend/AWS SES), per-brand
  sender identities, rate limits, unsubscribe + bounce handling wired to
  contact status.
- Reply ingestion (webhook/IMAP) with thread linking to companies and
  auto-pause on reply.
- Acceptance: full audit trail (sent/opened/replied/bounced) visible on the
  company timeline; kill-switch per brand.

## Sprint 5 — Analytics & handoff

- Funnel analytics (discovered → qualified → contacted → replied → meeting)
  per brand, exportable.
- CRM handoff (CSV/webhook) for won conversations.
- Hostinger production deployment runbook + uptime monitoring.
- Cost dashboard: provider spend per brand per month.

## Sprint 1 sign-off items (must close before Sprint 2)

1. Live Supabase provisioning + RLS verification (currently untested).
2. Human spot-check of the 110 seeded companies in the review UI.
3. GitHub remote push (repo is local-only until `gh`/credentials available).
