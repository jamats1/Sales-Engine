-- ═════════════════════════════════════════════════════════════
-- Migration 0003 — Provider engine (PERMA: free-first, paid-optional)
--
-- 1. Platform-level provider + budget settings (admin-controlled).
-- 2. provider_attempts: every provider call is logged (cost accounting,
--    fallback audit, duplicate-enrichment prevention).
-- 3. Email integrity: contacts.email_status gains 'generated' and
--    'accept_all'; a generated candidate can never become verified
--    without a real verification result (enforced in application code,
--    documented here as an invariant).
-- 4. Email dedupe: one email address per brand (partial unique index).
-- 5. contacts gains phone + discovered_by (provenance: which provider).
--
-- Idempotent: safe to re-run.
-- ═════════════════════════════════════════════════════════════

-- ── 1. provider_settings (platform-level, one row per provider) ──
create table if not exists provider_settings (
  provider text primary key,
  label text not null,
  kind text not null check (kind in ('discovery','contact','verification','ai')),
  cost_tier text not null default 'free' check (cost_tier in ('free','paid')),
  enabled boolean not null default true,
  cost_per_call_cents integer not null default 0,
  monthly_limit_cents integer,        -- null = no provider-specific spend cap
  daily_call_limit integer,           -- null = no provider-specific call cap
  priority integer not null default 100, -- lower = preferred by the router
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ── 2. budget_settings (singleton row) ──
create table if not exists budget_settings (
  id boolean primary key default true check (id),
  free_only boolean not null default true,          -- PERMA default: free mode
  monthly_budget_cents integer not null default 0,  -- PERMA default: $0
  daily_call_limit integer,                         -- platform-wide paid-call cap
  updated_by uuid,
  updated_at timestamptz not null default now()
);
insert into budget_settings (id) values (true) on conflict do nothing;

-- ── 3. provider_attempts (append-only usage log) ──
create table if not exists provider_attempts (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid references brands(id) on delete cascade,
  company_id uuid,
  provider text not null,
  operation text not null check (operation in ('search','contact_discovery','email_verification','ai_extract')),
  status text not null check (status in ('success','failed','skipped')),
  error text,
  calls integer not null default 1,
  cost_cents integer not null default 0,
  results integer not null default 0,
  duration_ms integer,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_provider_attempts_brand on provider_attempts(brand_id, created_at desc);
create index if not exists idx_provider_attempts_provider on provider_attempts(provider, created_at desc);
-- Duplicate-enrichment prevention: find recent successful attempts per company.
create index if not exists idx_provider_attempts_company on provider_attempts(provider, company_id, created_at desc);

-- ── 4. contacts: email integrity + provenance columns ──
alter table contacts drop constraint if exists contacts_email_status_check;
alter table contacts add constraint contacts_email_status_check
  check (email_status in ('unknown','found','generated','verified','accept_all','invalid'));
alter table contacts add column if not exists phone text;
alter table contacts add column if not exists discovered_by text;
-- One email address per brand, regardless of which provider surfaced it.
create unique index if not exists idx_contacts_brand_email
  on contacts(brand_id, lower(email)) where email is not null;

-- ═════════════════════════════════════════════════════════════
-- Row-level security
-- ═════════════════════════════════════════════════════════════
-- Platform-level helpers: membership/admin in ANY brand. Settings are
-- platform-wide (providers and budgets are not per-brand), so governance
-- is "any brand admin manages, any brand member reads".
create or replace function is_any_brand_member() returns boolean
language sql security definer stable as $$
  select exists (select 1 from memberships m where m.user_id = auth.uid());
$$;

create or replace function is_any_brand_admin() returns boolean
language sql security definer stable as $$
  select exists (select 1 from memberships m where m.user_id = auth.uid() and m.role = 'admin');
$$;

alter table provider_settings enable row level security;
alter table budget_settings enable row level security;
alter table provider_attempts enable row level security;

-- provider_settings / budget_settings: members read, platform admins write.
drop policy if exists provider_settings_member_read on provider_settings;
create policy provider_settings_member_read on provider_settings
  for select using (is_any_brand_member());
drop policy if exists provider_settings_admin_write on provider_settings;
create policy provider_settings_admin_write on provider_settings
  for insert with check (is_any_brand_admin());
drop policy if exists provider_settings_admin_update on provider_settings;
create policy provider_settings_admin_update on provider_settings
  for update using (is_any_brand_admin()) with check (is_any_brand_admin());

drop policy if exists budget_settings_member_read on budget_settings;
create policy budget_settings_member_read on budget_settings
  for select using (is_any_brand_member());
drop policy if exists budget_settings_admin_update on budget_settings;
create policy budget_settings_admin_update on budget_settings
  for update using (is_any_brand_admin()) with check (is_any_brand_admin());
-- The singleton row is seeded above; admins update it, never insert/delete.

-- provider_attempts: brand members read their brand's rows; editors write
-- (pipeline normally runs under the service role, which bypasses RLS).
drop policy if exists provider_attempts_member_read on provider_attempts;
create policy provider_attempts_member_read on provider_attempts
  for select using (is_brand_member(brand_id));
drop policy if exists provider_attempts_editor_write on provider_attempts;
create policy provider_attempts_editor_write on provider_attempts
  for insert with check (is_brand_editor(brand_id));
-- Append-only: no update/delete policies.

-- ═════════════════════════════════════════════════════════════
-- Seed the provider registry (known adapters; router reconciles).
-- Free providers are the permanent foundation and ship enabled.
-- Paid providers ship DISABLED — they require explicit admin opt-in,
-- configured credentials, and budget.
-- ═════════════════════════════════════════════════════════════
insert into provider_settings (provider, label, kind, cost_tier, enabled, cost_per_call_cents, priority, notes) values
  ('csv',                'CSV import',                          'discovery',    'free', true, 0, 10,  'User-supplied research files.'),
  ('wikidata',           'Wikidata (open dataset)',             'discovery',    'free', true, 0, 20,  'Free SPARQL endpoint; no key required.'),
  ('google_cse',         'Google Programmable Search',          'discovery',    'free', true, 0, 30,  'Free tier 100 queries/day; requires GOOGLE_CSE_API_KEY + GOOGLE_CSE_CX.'),
  ('team_page',          'Company website team/contact pages',  'contact',      'free', true, 0, 10,  'Polite fetch of public pages; robots.txt honored.'),
  ('email_pattern',      'Email pattern candidate generator',   'contact',      'free', true, 0, 90,  'Generated candidates only — never verified automatically.'),
  ('google_cse_contact', 'Google CSE contact snippets',         'contact',      'free', true, 0, 40,  'Shares the google_cse credentials and daily quota.'),
  ('hunter',             'Hunter.io',                           'contact',      'paid', false, 10, 50, 'Optional paid adapter. Requires HUNTER_API_KEY; verify pricing before enabling.'),
  ('hunter_verify',      'Hunter.io email verifier',            'verification', 'paid', false, 10, 50, 'Only a real verifier response may set email_status=verified.')
on conflict (provider) do nothing;
