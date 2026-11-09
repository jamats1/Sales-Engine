-- ─────────────────────────────────────────────────────────────
-- Soley + Huanda AI Sales Engine — initial schema (Sprint 0/1)
-- Postgres/Supabase. Mirrors the SQLite dev schema semantically.
-- Brand isolation is enforced with row-level security, not client filters.
-- ─────────────────────────────────────────────────────────────

create extension if not exists "pgcrypto";

-- ── brands ───────────────────────────────────────────────────
create table if not exists brands (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  domain text,
  active boolean not null default true,
  target_config jsonb not null default '{}'::jsonb,
  scoring_config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ── profiles (mirrors auth.users) ────────────────────────────
create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  name text,
  created_at timestamptz not null default now()
);

-- ── memberships ──────────────────────────────────────────────
create table if not exists memberships (
  user_id uuid not null references profiles(id) on delete cascade,
  brand_id uuid not null references brands(id) on delete cascade,
  role text not null check (role in ('admin','researcher','sales')),
  created_at timestamptz not null default now(),
  primary key (user_id, brand_id)
);

-- ── companies (canonical, shared across brands) ─────────────
create table if not exists companies (
  id uuid primary key default gen_random_uuid(),
  canonical_name text not null,
  display_name text not null,
  normalized_domain text unique,
  website text,
  country_code char(2),
  industry text,
  description text,
  buyer_type text,
  buying_signal text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_companies_country on companies(country_code);
create index if not exists idx_companies_industry on companies(industry);
create index if not exists idx_companies_canonical_name on companies(canonical_name);

-- ── brand_companies (per-brand evaluation) ──────────────────
create table if not exists brand_companies (
  brand_id uuid not null references brands(id) on delete cascade,
  company_id uuid not null references companies(id) on delete cascade,
  status text not null default 'new' check (status in ('new','needs_review','approved','rejected')),
  fit_score numeric(5,2),
  confidence numeric(5,2),
  score_explanation jsonb,
  flags jsonb not null default '[]'::jsonb,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (brand_id, company_id)
);
create index if not exists idx_brand_companies_status on brand_companies(brand_id, status);

-- ── sources ──────────────────────────────────────────────────
create table if not exists sources (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  source_url text,
  accessed_at timestamptz not null default now(),
  title text,
  source_type text not null default 'unknown',
  usage_rights text,
  job_id uuid
);
create index if not exists idx_sources_provider on sources(provider);

-- ── company_evidence ────────────────────────────────────────
create table if not exists company_evidence (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  source_id uuid references sources(id) on delete set null,
  claim_type text not null,
  claim_text text not null,
  excerpt text,
  observed_at timestamptz not null default now(),
  confidence numeric(5,2)
);
create index if not exists idx_evidence_company on company_evidence(company_id);

-- ── discovery_jobs ──────────────────────────────────────────
create table if not exists discovery_jobs (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  filters jsonb not null,
  status text not null default 'queued' check (status in ('queued','running','succeeded','failed','cancelled')),
  requested_count integer not null default 25,
  found_count integer not null default 0,
  accepted_count integer not null default 0,
  duplicate_count integer not null default 0,
  rejected_count integer not null default 0,
  needs_review_count integer not null default 0,
  error text,
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  run_after timestamptz,
  locked_by text,
  locked_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index if not exists idx_jobs_status on discovery_jobs(status, run_after);
create index if not exists idx_jobs_brand on discovery_jobs(brand_id, created_at desc);

create or replace function increment_job_attempts(p_job_id uuid) returns void
language sql as $$
  update discovery_jobs set attempts = attempts + 1, started_at = coalesce(started_at, now()) where id = p_job_id;
$$;

-- ── job_results (idempotent per job+identity) ───────────────
create table if not exists job_results (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references discovery_jobs(id) on delete cascade,
  company_id uuid references companies(id) on delete set null,
  outcome text not null check (outcome in ('found','duplicate','rejected','needs_review')),
  reason text,
  identity_key text not null,
  created_at timestamptz not null default now(),
  unique (job_id, identity_key)
);
create index if not exists idx_job_results_job on job_results(job_id, outcome);

-- ── audit_events ────────────────────────────────────────────
create table if not exists audit_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  actor_email text,
  brand_id uuid,
  entity text not null,
  entity_id uuid,
  action text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_audit_entity on audit_events(entity, entity_id);
create index if not exists idx_audit_brand on audit_events(brand_id, created_at desc);

-- ── provider_usage ──────────────────────────────────────────
create table if not exists provider_usage (
  provider text not null,
  day date not null,
  calls integer not null default 0,
  primary key (provider, day)
);

-- ═════════════════════════════════════════════════════════════
-- Row-level security
-- Helper: current user is a member of the brand.
-- ═════════════════════════════════════════════════════════════
create or replace function is_brand_member(p_brand_id uuid) returns boolean
language sql security definer stable as $$
  select exists (
    select 1 from memberships m
    where m.brand_id = p_brand_id and m.user_id = auth.uid()
  );
$$;

create or replace function is_brand_admin(p_brand_id uuid) returns boolean
language sql security definer stable as $$
  select exists (
    select 1 from memberships m
    where m.brand_id = p_brand_id and m.user_id = auth.uid() and m.role = 'admin'
  );
$$;

alter table profiles enable row level security;
alter table memberships enable row level security;
alter table brands enable row level security;
alter table companies enable row level security;
alter table brand_companies enable row level security;
alter table sources enable row level security;
alter table company_evidence enable row level security;
alter table discovery_jobs enable row level security;
alter table job_results enable row level security;
alter table audit_events enable row level security;
alter table provider_usage enable row level security;

-- profiles: users see only their own profile
drop policy if exists profiles_self on profiles;
create policy profiles_self on profiles
  for select using (id = auth.uid());
drop policy if exists profiles_self_update on profiles;
create policy profiles_self_update on profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

-- memberships: members see their own rows; admins manage their brand's rows
drop policy if exists memberships_member_read on memberships;
create policy memberships_member_read on memberships
  for select using (user_id = auth.uid() or is_brand_admin(brand_id));
drop policy if exists memberships_admin_write on memberships;
create policy memberships_admin_write on memberships
  for all using (is_brand_admin(brand_id)) with check (is_brand_admin(brand_id));

-- brands: visible to members only
drop policy if exists brands_member_read on brands;
create policy brands_member_read on brands
  for select using (is_brand_member(id));
drop policy if exists brands_admin_write on brands;
create policy brands_admin_write on brands
  for all using (is_brand_admin(id)) with check (is_brand_admin(id));

-- companies: visible only if linked to a brand the user belongs to
drop policy if exists companies_member_read on companies;
create policy companies_member_read on companies
  for select using (
    exists (
      select 1 from brand_companies bc
      where bc.company_id = companies.id and is_brand_member(bc.brand_id)
    )
  );
-- writes happen via the server (service role); members get no direct write
drop policy if exists companies_no_direct_insert on companies;
create policy companies_no_direct_insert on companies for insert with check (false);
drop policy if exists companies_no_direct_update on companies;
create policy companies_no_direct_update on companies for update using (false);

-- brand_companies: strictly brand-scoped
drop policy if exists brand_companies_member_read on brand_companies;
create policy brand_companies_member_read on brand_companies
  for select using (is_brand_member(brand_id));
drop policy if exists brand_companies_member_write on brand_companies;
create policy brand_companies_member_write on brand_companies
  for update using (is_brand_member(brand_id)) with check (is_brand_member(brand_id));

-- company_evidence: visible when the company is visible
drop policy if exists evidence_member_read on company_evidence;
create policy evidence_member_read on company_evidence
  for select using (
    exists (
      select 1 from brand_companies bc
      where bc.company_id = company_evidence.company_id and is_brand_member(bc.brand_id)
    )
  );

-- sources: visible when linked (via evidence) to a visible company
drop policy if exists sources_member_read on sources;
create policy sources_member_read on sources
  for select using (
    exists (
      select 1 from company_evidence e
      join brand_companies bc on bc.company_id = e.company_id
      where e.source_id = sources.id and is_brand_member(bc.brand_id)
    )
  );

-- discovery jobs & results: brand-scoped
drop policy if exists jobs_member_read on discovery_jobs;
create policy jobs_member_read on discovery_jobs
  for select using (is_brand_member(brand_id));
drop policy if exists jobs_member_insert on discovery_jobs;
create policy jobs_member_insert on discovery_jobs
  for insert with check (is_brand_member(brand_id));
drop policy if exists job_results_member_read on job_results;
create policy job_results_member_read on job_results
  for select using (
    exists (select 1 from discovery_jobs j where j.id = job_results.job_id and is_brand_member(j.brand_id))
  );

-- audit events: brand-scoped read; writes via server
drop policy if exists audit_member_read on audit_events;
create policy audit_member_read on audit_events
  for select using (brand_id is null or is_brand_member(brand_id));

-- provider usage: read for any authenticated user (aggregate, not sensitive)
drop policy if exists provider_usage_read on provider_usage;
create policy provider_usage_read on provider_usage
  for select using (auth.uid() is not null);
