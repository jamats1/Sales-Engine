-- Cc/Bcc support for manual replies and forwards (Phase 4, item #3 -
-- confirmed absent in the original review). Additive only; existing rows
-- default to an empty list, meaning "no Cc/Bcc recorded" for every
-- message sent or received before this.
alter table email_messages add column if not exists cc_addresses jsonb not null default '[]'::jsonb;
alter table email_messages add column if not exists bcc_addresses jsonb not null default '[]'::jsonb;
