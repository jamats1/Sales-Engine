-- Inbound sync was silently stuck on both mailboxes: the IMAP adapter used a
-- sequence-number SEARCH, which this provider truncates to a stale per-session
-- message count, so newly delivered mail stopped being seen while "health"
-- stayed "ok" (see src/server/email/adapters.ts receiveSince fix). This column
-- lets a stuck sync show up as a visible backlog instead of only a green badge.
alter table email_mailboxes add column if not exists sync_backlog int not null default 0;
