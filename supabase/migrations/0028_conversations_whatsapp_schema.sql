-- 0028_conversations_whatsapp_schema.sql
-- Roadmap P1 #7: channel-abstraction schema (email + future WhatsApp),
-- schema only — no WhatsApp-specific code exists yet (that's item #10,
-- its own later release, gated on Meta Business approval).
--
-- Additive only: email_threads/email_messages keep working exactly as
-- before. The new `conversations` table is the one thing actually wired
-- in now — every new email thread links to one via conversation_id, so
-- the abstraction is "exercised by email alone" per the acceptance
-- criteria, before any WhatsApp-specific code is written against it.
-- whatsapp_consents/whatsapp_messages/channel_accounts are empty, ready
-- tables with zero application code reading or writing them yet.

create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  channel text not null check (channel in ('email','whatsapp')),
  contact_id uuid references contacts(id) on delete set null,
  company_id uuid references companies(id) on delete set null,
  status text not null default 'open' check (status in ('open','archived')),
  assigned_to uuid references profiles(id),
  starred boolean not null default false,
  needs_attention boolean not null default false,
  last_message_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_conversations_brand on conversations(brand_id, status, last_message_at desc);

alter table email_threads add column if not exists conversation_id uuid references conversations(id) on delete set null;

create table if not exists channel_accounts (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  channel text not null check (channel in ('whatsapp')),
  display_name text,
  phone_number text,
  external_account_id text,
  status text not null default 'disabled' check (status in ('disabled','pending','active')),
  created_at timestamptz not null default now()
);

create table if not exists whatsapp_consents (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  contact_id uuid references contacts(id) on delete set null,
  phone_number text not null,
  opted_in boolean not null default false,
  source text,
  consented_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (brand_id, phone_number)
);

create table if not exists whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  conversation_id uuid not null references conversations(id) on delete cascade,
  contact_id uuid references contacts(id) on delete set null,
  direction text not null check (direction in ('outbound','inbound')),
  from_number text not null,
  to_number text not null,
  body_text text not null default '',
  wa_message_id text,
  template_name text,
  status text not null default 'sent' check (status in ('sent','delivered','read','failed')),
  created_at timestamptz not null default now()
);
create index if not exists idx_whatsapp_messages_conversation on whatsapp_messages(conversation_id, created_at);

alter table conversations enable row level security;
alter table channel_accounts enable row level security;
alter table whatsapp_consents enable row level security;
alter table whatsapp_messages enable row level security;

drop policy if exists conversations_member on conversations;
create policy conversations_member on conversations for all
  using (is_brand_member(brand_id)) with check (is_brand_member(brand_id));
drop policy if exists channel_accounts_member on channel_accounts;
create policy channel_accounts_member on channel_accounts for all
  using (is_brand_member(brand_id)) with check (is_brand_member(brand_id));
drop policy if exists whatsapp_consents_member on whatsapp_consents;
create policy whatsapp_consents_member on whatsapp_consents for all
  using (is_brand_member(brand_id)) with check (is_brand_member(brand_id));
drop policy if exists whatsapp_messages_member on whatsapp_messages;
create policy whatsapp_messages_member on whatsapp_messages for all
  using (is_brand_member(brand_id)) with check (is_brand_member(brand_id));
