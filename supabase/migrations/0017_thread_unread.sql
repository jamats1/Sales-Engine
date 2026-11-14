-- Unread/read indicator for Inbox conversations (Phase 4 item #4, confirmed
-- absent in the original review - "unread/read indicators" was not built).
-- Defaults true (no false "unread" badge on everything that already
-- existed) - the application explicitly sets it false on new inbound mail.
alter table email_threads add column if not exists is_read boolean not null default true;
