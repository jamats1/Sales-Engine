-- ─────────────────────────────────────────────────────────────
-- Migration 0002 — Commercial Intelligence data foundation (Phase C)
-- Additive only: creates five new tables, one helper function, RLS policies.
-- Does not alter any 0001 table. brand_companies keeps its composite primary
-- key (brand_id, company_id); all new brand-company-scoped tables reference
-- it with composite foreign keys.
-- ─────────────────────────────────────────────────────────────

-- ── 1. icp_segments ──────────────────────────────────────────
-- Multiple independently configurable ICPs per brand. brands.target_config
-- stays as the fallback default; segments never replace it.
create table if not exists icp_segments (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  name text not null,
  description text,
  is_active boolean not null default true,
  countries jsonb not null default '[]'::jsonb,
  industries jsonb not null default '[]'::jsonb,
  sub_industries jsonb not null default '[]'::jsonb,
  company_types jsonb not null default '[]'::jsonb,
  company_sizes jsonb not null default '[]'::jsonb,
  buyer_profiles jsonb not null default '[]'::jsonb,
  product_categories jsonb not null default '[]'::jsonb,
  exclusion_criteria jsonb not null default '[]'::jsonb,
  scoring_weights jsonb,                -- null = inherit brand.scoring_config
  created_by uuid,                      -- mirrors discovery_jobs.created_by (no FK, driver-agnostic)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (brand_id, name)
);
create index if not exists idx_icp_segments_brand on icp_segments(brand_id, is_active);

-- ── 2. account_profiles ──────────────────────────────────────
-- Structured commercial research, 1:1 with a brand-company relationship.
-- Every populated field is expected to be backed by company_evidence rows;
-- that linkage is enforced in application code, NOT by the database.
create table if not exists account_profiles (
  brand_id uuid not null,
  company_id uuid not null,
  business_model text,
  purchasing_relevance text,
  documented_projects jsonb not null default '[]'::jsonb,
  expansion_activity text,
  procurement_activity text,
  sourcing_info text,
  competitor_info text,
  confidence text check (confidence in ('low','medium','high')),
  researched_at timestamptz,
  data_freshness_at timestamptz,
  researched_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (brand_id, company_id),
  foreign key (brand_id, company_id)
    references brand_companies(brand_id, company_id) on delete cascade
);

-- ── 3. signals ───────────────────────────────────────────────
-- Real, sourced buying/commercial signals. Industry membership alone is
-- never a signal; every row must cite a source (source_id NOT NULL).
create table if not exists signals (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null,
  company_id uuid not null,
  icp_segment_id uuid references icp_segments(id) on delete set null,
  category text not null check (category in (
    'infrastructure_project','factory_construction','manufacturing_expansion',
    'government_tender','private_procurement','equipment_replacement',
    'retail_expansion','product_launch','distribution_agreement',
    'import_sourcing','new_brand_development','supplier_registration'
  )),
  description text not null,
  source_id uuid not null references sources(id) on delete restrict,
  published_at timestamptz,             -- original publication date, preserved as-is
  detected_at timestamptz not null default now(),
  confidence text check (confidence in ('low','medium','high')),
  commercial_relevance text,
  recommended_action text,
  status text not null default 'active' check (status in ('active','expired','dismissed')),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (brand_id, company_id)
    references brand_companies(brand_id, company_id) on delete cascade,
  -- Idempotent ingestion: same company + same source + same category = one signal.
  unique (brand_id, company_id, source_id, category)
);
create index if not exists idx_signals_brand_status on signals(brand_id, status);
create index if not exists idx_signals_company on signals(brand_id, company_id);
create index if not exists idx_signals_expiry on signals(expires_at) where status = 'active';

-- ── 4. contacts ──────────────────────────────────────────────
-- Business-context decision-makers. Emails are never marked 'verified'
-- without a genuine verifier response (application-enforced: verified_at and
-- verification_provider must both be set by the verifying code path).
-- email holds the primary address; a future contact_emails child table can
-- add secondary addresses without redesign (dedupe is by normalized name,
-- not by email).
create table if not exists contacts (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null,
  company_id uuid not null,
  full_name text not null,
  role text,
  department text,
  profile_url text,
  email text,
  email_status text not null default 'unknown' check (email_status in ('unknown','found','verified','invalid')),
  email_source_id uuid references sources(id) on delete set null,
  verification_provider text,
  verified_at timestamptz,
  influence text,
  confidence text check (confidence in ('low','medium','high')),
  source_id uuid not null references sources(id) on delete restrict,
  review_status text not null default 'pending' check (review_status in ('pending','approved','rejected')),
  normalized_name text generated always as (lower(btrim(full_name))) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (brand_id, company_id)
    references brand_companies(brand_id, company_id) on delete cascade,
  -- No duplicate normalized contacts within a brand/company.
  unique (brand_id, company_id, normalized_name)
);
create index if not exists idx_contacts_brand_review on contacts(brand_id, review_status);
create index if not exists idx_contacts_company on contacts(brand_id, company_id);

-- ── 5. qualification_scores ──────────────────────────────────
-- Append-only history of six-dimension qualification. NULL = not yet
-- assessed; a NULL dimension never contributes to the composite (composite
-- is computed in application code from present dimensions only, so the
-- composite can never disguise missing dimensions).
create table if not exists qualification_scores (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null,
  company_id uuid not null,
  icp_segment_id uuid references icp_segments(id) on delete set null,
  icp_fit integer check (icp_fit between 0 and 100),
  product_relevance integer check (product_relevance between 0 and 100),
  buying_intent integer check (buying_intent between 0 and 100),
  contact_quality integer check (contact_quality between 0 and 100),
  evidence_confidence integer check (evidence_confidence between 0 and 100),
  commercial_potential integer check (commercial_potential between 0 and 100),
  composite integer check (composite between 0 and 100),
  explanations jsonb not null default '{}'::jsonb,
  model text not null,                  -- e.g. 'fit-1.1.0', 'manual', or an AI model id
  scoring_version text not null,
  computed_at timestamptz not null default now(),
  foreign key (brand_id, company_id)
    references brand_companies(brand_id, company_id) on delete cascade
);
create index if not exists idx_qual_scores_latest
  on qualification_scores(brand_id, company_id, computed_at desc);

-- ═════════════════════════════════════════════════════════════
-- Row-level security — same membership pattern as 0001.
-- Editor = admin or researcher (research data management).
-- ═════════════════════════════════════════════════════════════
create or replace function is_brand_editor(p_brand_id uuid) returns boolean
language sql security definer stable as $$
  select exists (
    select 1 from memberships m
    where m.brand_id = p_brand_id and m.user_id = auth.uid() and m.role in ('admin','researcher')
  );
$$;

alter table icp_segments enable row level security;
alter table account_profiles enable row level security;
alter table signals enable row level security;
alter table contacts enable row level security;
alter table qualification_scores enable row level security;

-- icp_segments: members read; only brand admins manage definitions.
drop policy if exists icp_segments_member_read on icp_segments;
create policy icp_segments_member_read on icp_segments
  for select using (is_brand_member(brand_id));
drop policy if exists icp_segments_admin_write on icp_segments;
create policy icp_segments_admin_write on icp_segments
  for insert with check (is_brand_admin(brand_id));
drop policy if exists icp_segments_admin_update on icp_segments;
create policy icp_segments_admin_update on icp_segments
  for update using (is_brand_admin(brand_id)) with check (is_brand_admin(brand_id));
drop policy if exists icp_segments_admin_delete on icp_segments;
create policy icp_segments_admin_delete on icp_segments
  for delete using (is_brand_admin(brand_id));

-- account_profiles / signals / contacts / qualification_scores:
-- members read their brand; editors (admin+researcher) write their brand.
-- Sales-only roles get read access and no writes.
drop policy if exists account_profiles_member_read on account_profiles;
create policy account_profiles_member_read on account_profiles
  for select using (is_brand_member(brand_id));
drop policy if exists account_profiles_editor_write on account_profiles;
create policy account_profiles_editor_write on account_profiles
  for insert with check (is_brand_editor(brand_id));
drop policy if exists account_profiles_editor_update on account_profiles;
create policy account_profiles_editor_update on account_profiles
  for update using (is_brand_editor(brand_id)) with check (is_brand_editor(brand_id));

drop policy if exists signals_member_read on signals;
create policy signals_member_read on signals
  for select using (is_brand_member(brand_id));
drop policy if exists signals_editor_write on signals;
create policy signals_editor_write on signals
  for insert with check (is_brand_editor(brand_id));
drop policy if exists signals_editor_update on signals;
create policy signals_editor_update on signals
  for update using (is_brand_editor(brand_id)) with check (is_brand_editor(brand_id));

drop policy if exists contacts_member_read on contacts;
create policy contacts_member_read on contacts
  for select using (is_brand_member(brand_id));
drop policy if exists contacts_editor_write on contacts;
create policy contacts_editor_write on contacts
  for insert with check (is_brand_editor(brand_id));
drop policy if exists contacts_editor_update on contacts;
create policy contacts_editor_update on contacts
  for update using (is_brand_editor(brand_id)) with check (is_brand_editor(brand_id));

drop policy if exists qualification_scores_member_read on qualification_scores;
create policy qualification_scores_member_read on qualification_scores
  for select using (is_brand_member(brand_id));
drop policy if exists qualification_scores_editor_write on qualification_scores;
create policy qualification_scores_editor_write on qualification_scores
  for insert with check (is_brand_editor(brand_id));
-- Score history is append-only for users: no update/delete policies.
