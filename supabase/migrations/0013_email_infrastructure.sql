-- 0013: Hybrid email infrastructure — campaign engine, unified inbox.
-- Fully additive and backward-compatible. All tables are brand-scoped and
-- reuse existing contacts/companies/brands. Credentials are stored
-- AES-256-GCM encrypted (email_mailbox_credentials.credential_enc) and are
-- never readable through RLS — only the service role (server) can decrypt.

-- ── Mailboxes ─────────────────────────────────────────────────
create table if not exists email_mailboxes (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  name text not null,
  email_address text not null,
  provider text not null check (provider in ('smtp','gmail','microsoft','resend','sendgrid','mailgun','ses')),
  provider_config jsonb not null default '{}'::jsonb,
  sending_status text not null default 'active' check (sending_status in ('active','paused','disconnected')),
  auth_status text not null default 'untested' check (auth_status in ('ok','expired','error','untested')),
  health text not null default 'untested' check (health in ('ok','degraded','error','untested')),
  daily_limit int not null default 50 check (daily_limit >= 0),
  hourly_limit int not null default 20 check (hourly_limit >= 0),
  timezone text not null default 'UTC',
  last_sync_at timestamptz,
  bounce_count int not null default 0,
  complaint_count int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (brand_id, email_address)
);
create index if not exists idx_email_mailboxes_brand on email_mailboxes(brand_id);

create table if not exists email_mailbox_credentials (
  id uuid primary key default gen_random_uuid(),
  mailbox_id uuid not null references email_mailboxes(id) on delete cascade,
  credential_enc text not null, -- base64(iv).base64(tag).base64(ciphertext)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (mailbox_id)
);

-- ── Domains ───────────────────────────────────────────────────
create table if not exists email_domains (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  domain text not null,
  verified boolean not null default false,
  spf_status text not null default 'unknown' check (spf_status in ('unknown','valid','invalid','missing')),
  dkim_status text not null default 'unknown' check (dkim_status in ('unknown','valid','invalid','missing')),
  dmarc_status text not null default 'unknown' check (dmarc_status in ('unknown','valid','invalid','missing')),
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (brand_id, domain)
);

-- ── Campaigns ─────────────────────────────────────────────────
create table if not exists email_campaigns (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  name text not null,
  description text,
  target_market text,
  country text,
  industry text,
  offering text,
  status text not null default 'draft'
    check (status in ('draft','pending_approval','scheduled','active','paused','completed','cancelled','failed')),
  tone text not null default 'professional'
    check (tone in ('professional','conversational','executive','technical','commercial')),
  ai_enabled boolean not null default true,
  mailbox_ids jsonb not null default '[]'::jsonb,
  daily_limit int not null default 100 check (daily_limit >= 0),
  timezone text not null default 'UTC',
  permitted_days jsonb not null default '[1,2,3,4,5]'::jsonb, -- 0=Sun
  window_start_hour int not null default 8 check (window_start_hour between 0 and 23),
  window_end_hour int not null default 18 check (window_end_hour between 0 and 24),
  schedule_at timestamptz,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_email_campaigns_brand on email_campaigns(brand_id, status);

create table if not exists email_sequence_steps (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references email_campaigns(id) on delete cascade,
  step_index int not null,
  subject text not null,
  body text not null,
  delay_days int not null default 0,
  unique (campaign_id, step_index)
);

create table if not exists email_campaign_recipients (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references email_campaigns(id) on delete cascade,
  contact_id uuid not null references contacts(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending','sent','replied','bounced','unsubscribed','suppressed','skipped','failed')),
  current_step int not null default 0,
  next_send_at timestamptz,
  sent_count int not null default 0,
  token text not null default encode(gen_random_bytes(18), 'hex'),
  last_event_at timestamptz,
  created_at timestamptz not null default now(),
  unique (campaign_id, contact_id)
);
create index if not exists idx_email_recipients_due on email_campaign_recipients(status, next_send_at);
create index if not exists idx_email_recipients_contact on email_campaign_recipients(contact_id);

-- ── Inbox ─────────────────────────────────────────────────────
create table if not exists email_threads (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  mailbox_id uuid references email_mailboxes(id) on delete set null,
  contact_id uuid references contacts(id) on delete set null,
  company_id uuid references companies(id) on delete set null,
  campaign_id uuid references email_campaigns(id) on delete set null,
  recipient_id uuid references email_campaign_recipients(id) on delete set null,
  subject text not null default '',
  status text not null default 'open' check (status in ('open','archived')),
  assigned_to uuid references profiles(id),
  starred boolean not null default false,
  needs_attention boolean not null default false,
  last_message_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_email_threads_brand on email_threads(brand_id, status, last_message_at desc);

create table if not exists email_messages (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  mailbox_id uuid references email_mailboxes(id) on delete set null,
  thread_id uuid not null references email_threads(id) on delete cascade,
  campaign_id uuid references email_campaigns(id) on delete set null,
  recipient_id uuid references email_campaign_recipients(id) on delete set null,
  direction text not null check (direction in ('outbound','inbound')),
  from_address text not null,
  to_addresses jsonb not null default '[]'::jsonb,
  subject text not null default '',
  body_text text not null default '',
  rfc_message_id text,
  in_reply_to text,
  references_ids jsonb not null default '[]'::jsonb,
  ai_classification text,
  ai_confidence numeric(4,3),
  ai_summary text,
  ai_recommended_action text,
  classified_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists idx_email_messages_rfc
  on email_messages(mailbox_id, rfc_message_id) where rfc_message_id is not null;
create index if not exists idx_email_messages_thread on email_messages(thread_id, created_at);
create index if not exists idx_email_messages_brand on email_messages(brand_id, created_at desc);

create table if not exists email_thread_notes (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references email_threads(id) on delete cascade,
  author_id uuid references profiles(id),
  body text not null,
  created_at timestamptz not null default now()
);

-- ── Events / suppression / webhooks ───────────────────────────
create table if not exists email_events (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  message_id uuid references email_messages(id) on delete cascade,
  type text not null check (type in ('sent','delivered','opened','bounced','complaint','replied','unsubscribed','failed')),
  provider text not null default 'system',
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_email_events_msg on email_events(message_id);
create index if not exists idx_email_events_brand on email_events(brand_id, type, created_at);

create table if not exists email_suppressions (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  email_address text not null,
  domain text,
  reason text not null check (reason in ('unsubscribe','hard_bounce','complaint','manual','invalid')),
  source text not null default 'manual',
  created_at timestamptz not null default now()
);
create unique index if not exists idx_email_suppressions_addr
  on email_suppressions(brand_id, lower(email_address));

create table if not exists email_webhook_events (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid references brands(id) on delete cascade,
  provider text not null,
  provider_event_id text not null,
  payload jsonb not null default '{}'::jsonb,
  processed boolean not null default false,
  created_at timestamptz not null default now(),
  unique (provider, provider_event_id)
);

create table if not exists email_sync_cursors (
  mailbox_id uuid primary key references email_mailboxes(id) on delete cascade,
  cursor text not null default '',
  updated_at timestamptz not null default now()
);

-- ── RLS ───────────────────────────────────────────────────────
alter table email_mailboxes enable row level security;
alter table email_domains enable row level security;
alter table email_campaigns enable row level security;
alter table email_sequence_steps enable row level security;
alter table email_campaign_recipients enable row level security;
alter table email_threads enable row level security;
alter table email_messages enable row level security;
alter table email_thread_notes enable row level security;
alter table email_events enable row level security;
alter table email_suppressions enable row level security;
alter table email_webhook_events enable row level security;
alter table email_sync_cursors enable row level security;
-- Credentials are service-role only: deliberately NO select policy.
alter table email_mailbox_credentials enable row level security;

create policy email_mailboxes_member on email_mailboxes for all
  using (is_brand_member(brand_id)) with check (is_brand_member(brand_id));
create policy email_domains_member on email_domains for all
  using (is_brand_member(brand_id)) with check (is_brand_member(brand_id));
create policy email_campaigns_member on email_campaigns for all
  using (is_brand_member(brand_id)) with check (is_brand_member(brand_id));
create policy email_steps_member on email_sequence_steps for all
  using (exists (select 1 from email_campaigns c where c.id = campaign_id and is_brand_member(c.brand_id)))
  with check (exists (select 1 from email_campaigns c where c.id = campaign_id and is_brand_member(c.brand_id)));
create policy email_recipients_member on email_campaign_recipients for all
  using (exists (select 1 from email_campaigns c where c.id = campaign_id and is_brand_member(c.brand_id)))
  with check (exists (select 1 from email_campaigns c where c.id = campaign_id and is_brand_member(c.brand_id)));
create policy email_threads_member on email_threads for all
  using (is_brand_member(brand_id)) with check (is_brand_member(brand_id));
create policy email_messages_member on email_messages for all
  using (is_brand_member(brand_id)) with check (is_brand_member(brand_id));
create policy email_notes_member on email_thread_notes for all
  using (exists (select 1 from email_threads t where t.id = thread_id and is_brand_member(t.brand_id)))
  with check (exists (select 1 from email_threads t where t.id = thread_id and is_brand_member(t.brand_id)));
create policy email_events_member on email_events for all
  using (is_brand_member(brand_id)) with check (is_brand_member(brand_id));
create policy email_suppressions_member on email_suppressions for all
  using (is_brand_member(brand_id)) with check (is_brand_member(brand_id));
create policy email_webhooks_member on email_webhook_events for all
  using (brand_id is null or is_brand_member(brand_id))
  with check (brand_id is null or is_brand_member(brand_id));
create policy email_cursors_member on email_sync_cursors for all
  using (exists (select 1 from email_mailboxes m where m.id = mailbox_id and is_brand_member(m.brand_id)))
  with check (exists (select 1 from email_mailboxes m where m.id = mailbox_id and is_brand_member(m.brand_id)));
