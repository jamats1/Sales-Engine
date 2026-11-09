-- ═════════════════════════════════════════════════════════════
-- Migration 0004 — Contact attribution flags
--
-- contacts.flags: JSON array of attribution/quality markers recorded at
-- persistence time by the enrichment router. Known values:
--   'group_domain_uncertain'        — email domain looks like a group/
--                                     subsidiary domain; human should confirm
--   'third_party_domain_reassigned' — email belonged to a different domain
--                                     than the host page's company; contact
--                                     was attached to the real domain owner
-- Nothing is deleted; uncertainty is flagged, never hidden.
-- Idempotent: safe to re-run.
-- ═════════════════════════════════════════════════════════════

alter table contacts add column if not exists flags jsonb not null default '[]'::jsonb;
