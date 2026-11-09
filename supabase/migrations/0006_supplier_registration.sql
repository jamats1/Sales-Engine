-- 0006_supplier_registration.sql
-- Phase F (Block 1): worldwide supplier-registration intelligence.
-- Opportunities + requirements are brand-AGNOSTIC market intelligence
-- (like tenders); per-brand relevance, documents and applications are
-- strictly brand-scoped (like tender_brand_relevance / brand_companies).
-- Worldwide by design: country_code is any ISO-3166 alpha-2 — no whitelist.
-- Idempotent.

-- ── supplier_registration_opportunities ─────────────────────────────────
create table if not exists supplier_registration_opportunities (
  id uuid primary key default gen_random_uuid(),
  country_code text not null
    check (length(country_code) = 2 and country_code = upper(country_code)), -- ISO-3166 alpha-2; 'XX' = multilateral
  region text check (region in ('africa','asia','europe','north_america','south_america','middle_east','oceania','multilateral')),
  jurisdiction text check (jurisdiction in ('national','state_province','municipal','soe','institutional','multilateral')),
  institution text not null,
  portal_name text,
  registration_url text,
  instructions_url text,
  -- Normalized key: NOT NULL DEFAULT '' so a plain composite UNIQUE works
  -- (no expression index needed); '' means "general / uncategorized".
  supplier_category text not null default '',
  commodity_codes jsonb not null default '[]'::jsonb,
  eligibility_class text not null default 'unknown'
    check (eligibility_class in ('international_accepted','international_conditional',
      'local_incorporation_mandatory','local_representative_mandatory','unknown')),
  accepted_supplier_countries jsonb,      -- null = unknown
  local_incorporation_required boolean,   -- null = unknown
  local_representative_required boolean,
  local_tax_registration_required boolean,
  international_bank_accepted boolean,
  local_language_required boolean,
  required_certifications jsonb not null default '[]'::jsonb,
  registration_fee_amount numeric,
  registration_fee_currency text,
  registration_duration text,
  renewal_notes text,
  registration_model text not null default 'unavailable'
    check (registration_model in ('open','periodic','tender_specific','invitation_only','closed','unavailable')),
  opens_at timestamptz,
  closes_at timestamptz,
  source_id uuid references sources(id) on delete set null,
  verification_status text not null default 'needs_verification'
    check (verification_status in ('verified','needs_verification','unverifiable')),
  last_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (country_code, institution, supplier_category),
  -- Anti-fabrication: a VERIFIED record must carry official evidence + check date.
  constraint sro_verified_needs_evidence
    check (verification_status <> 'verified' or (source_id is not null and last_checked_at is not null))
);
create index if not exists idx_sro_country on supplier_registration_opportunities (country_code, region);
create index if not exists idx_sro_model on supplier_registration_opportunities (registration_model, closes_at);
create index if not exists idx_sro_eligibility on supplier_registration_opportunities (eligibility_class);

-- ── supplier_registration_requirements ──────────────────────────────────
create table if not exists supplier_registration_requirements (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null references supplier_registration_opportunities(id) on delete cascade,
  requirement_type text not null
    check (requirement_type in ('document','eligibility','certification','financial','legal')),
  name text not null,
  mandatory boolean not null default true,
  applies_to jsonb not null default '[]'::jsonb,  -- supplier categories; [] = all
  notes text,
  created_at timestamptz not null default now(),
  unique (opportunity_id, name)
);

-- ── supplier_registration_brand_relevance: per-brand (both / one / neither) ──
create table if not exists supplier_registration_brand_relevance (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null references supplier_registration_opportunities(id) on delete cascade,
  brand_id uuid not null references brands(id) on delete cascade,
  matched_categories jsonb not null default '[]'::jsonb,
  relevance text check (relevance in ('low','medium','high')), -- null = not relevant to this brand
  explanation text,
  status text not null default 'new' check (status in ('new','reviewed','dismissed','accepted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (opportunity_id, brand_id)
);
create index if not exists idx_srbr_brand on supplier_registration_brand_relevance (brand_id, status);

-- ── supplier_document_library: per-brand CONFIDENTIAL documents ─────────
create table if not exists supplier_document_library (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  category text not null,                 -- company | financial | compliance | product
  name text not null,
  storage_path text not null,             -- private key, never a public URL
  issued_at date,
  expires_at date,
  verification_status text not null default 'uploaded'
    check (verification_status in ('uploaded','verified','expired','rejected')),
  uploaded_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (brand_id, category, name),
  unique (id, brand_id),                  -- composite FK target (brand consistency)
  -- Storage keys are brand-prefixed; metadata can never point across brands.
  constraint sdl_path_brand_prefixed
    check (storage_path like cast(brand_id as text) || '/%')
);
create index if not exists idx_sdl_brand_expiry on supplier_document_library (brand_id, expires_at);

-- ── supplier_registration_applications: tracking only, NO auto-submission ──
create table if not exists supplier_registration_applications (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  opportunity_id uuid not null references supplier_registration_opportunities(id) on delete cascade,
  status text not null default 'researching'
    check (status in ('researching','preparing','ready','submitted_manually','approved','rejected','expired')),
  eligibility_status text
    check (eligibility_status in ('eligible','potentially_eligible','ineligible','unknown')),
  missing_requirements jsonb not null default '[]'::jsonb,
  blocking_requirements jsonb not null default '[]'::jsonb,
  next_action text,
  human_decision_at timestamptz,          -- set by humans; preserved on reruns
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (brand_id, opportunity_id),
  unique (id, brand_id)                   -- composite FK target
);

-- ── application_document_coverage: requirement ↔ library document ────────
create table if not exists application_document_coverage (
  application_id uuid not null,
  requirement_id uuid not null references supplier_registration_requirements(id) on delete cascade,
  document_id uuid,
  brand_id uuid not null,                 -- denormalized for RLS + FK consistency
  coverage text not null default 'missing'
    check (coverage in ('missing','covered','expired','needs_renewal')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (application_id, requirement_id),
  -- Composite FKs: a coverage row can never mix brands.
  foreign key (application_id, brand_id)
    references supplier_registration_applications (id, brand_id) on delete cascade,
  foreign key (document_id, brand_id)
    references supplier_document_library (id, brand_id) on delete set null
);

-- ── supplier_registration_events: lifecycle log (mirrors tender_events) ──
create table if not exists supplier_registration_events (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid references supplier_registration_opportunities(id) on delete cascade,
  application_id uuid references supplier_registration_applications(id) on delete cascade,
  brand_id uuid references brands(id) on delete cascade, -- null = opportunity-level (shared)
  field text not null,
  old_value text,
  new_value text,
  created_at timestamptz not null default now(),
  check (opportunity_id is not null or application_id is not null)
);
create index if not exists idx_sre_opportunity on supplier_registration_events (opportunity_id);
create index if not exists idx_sre_application on supplier_registration_events (application_id);

-- ── provider registry: free supplier-registration sources ───────────────
insert into provider_settings (provider, label, kind, cost_tier, enabled, cost_per_call_cents, priority, notes)
values
  ('ungm',          'UN Global Marketplace',              'discovery', 'free', true, 0, 20, 'Free supplier registration, international by design.'),
  ('ted_eu',        'EU Tenders Electronic Daily',        'discovery', 'free', true, 0, 21, 'Public TED search; eSender profiles.'),
  ('sam_gov',       'SAM.gov (US federal)',               'discovery', 'free', true, 0, 22, 'Entity registration; foreign entities need NCAGE + UEI.'),
  ('supplier_portal_check', 'Portal availability checks', 'discovery', 'free', true, 0, 23, 'Lightweight HTTP checks of official registration pages; failures recorded, never gap-filled.')
on conflict (provider) do nothing;

-- ── RLS ──────────────────────────────────────────────────────────────────
alter table supplier_registration_opportunities enable row level security;
alter table supplier_registration_requirements enable row level security;
alter table supplier_registration_brand_relevance enable row level security;
alter table supplier_document_library enable row level security;
alter table supplier_registration_applications enable row level security;
alter table application_document_coverage enable row level security;
alter table supplier_registration_events enable row level security;

-- opportunities: shared market intelligence — any brand member reads; service writes
drop policy if exists sro_member_read on supplier_registration_opportunities;
create policy sro_member_read on supplier_registration_opportunities
  for select using (exists (select 1 from memberships m where m.user_id = auth.uid()));
drop policy if exists sro_no_direct_insert on supplier_registration_opportunities;
create policy sro_no_direct_insert on supplier_registration_opportunities for insert with check (false);
drop policy if exists sro_no_direct_update on supplier_registration_opportunities;
create policy sro_no_direct_update on supplier_registration_opportunities for update using (false);
drop policy if exists sro_no_direct_delete on supplier_registration_opportunities;
create policy sro_no_direct_delete on supplier_registration_opportunities for delete using (false);

-- requirements: readable with the parent opportunity; service writes
drop policy if exists srr_member_read on supplier_registration_requirements;
create policy srr_member_read on supplier_registration_requirements
  for select using (exists (select 1 from memberships m where m.user_id = auth.uid()));
drop policy if exists srr_no_writes on supplier_registration_requirements;
create policy srr_no_writes on supplier_registration_requirements for insert with check (false);

-- brand relevance: strictly brand-scoped; members may update their own brand's rows
-- (review status). Application code only ever writes `status` through this path.
drop policy if exists srbr_member_read on supplier_registration_brand_relevance;
create policy srbr_member_read on supplier_registration_brand_relevance
  for select using (is_brand_member(brand_id));
drop policy if exists srbr_member_write on supplier_registration_brand_relevance;
create policy srbr_member_write on supplier_registration_brand_relevance
  for update using (is_brand_member(brand_id)) with check (is_brand_member(brand_id));

-- document library: strictly brand-scoped, members manage their own brand's documents.
-- NEVER readable across brands — confidential.
drop policy if exists sdl_member_read on supplier_document_library;
create policy sdl_member_read on supplier_document_library
  for select using (is_brand_member(brand_id));
drop policy if exists sdl_member_insert on supplier_document_library;
create policy sdl_member_insert on supplier_document_library
  for insert with check (is_brand_member(brand_id));
drop policy if exists sdl_member_update on supplier_document_library;
create policy sdl_member_update on supplier_document_library
  for update using (is_brand_member(brand_id)) with check (is_brand_member(brand_id));
drop policy if exists sdl_admin_delete on supplier_document_library;
create policy sdl_admin_delete on supplier_document_library
  for delete using (is_brand_admin(brand_id));

-- applications: strictly brand-scoped; members update their own brand's rows
drop policy if exists sra_member_read on supplier_registration_applications;
create policy sra_member_read on supplier_registration_applications
  for select using (is_brand_member(brand_id));
drop policy if exists sra_member_write on supplier_registration_applications;
create policy sra_member_write on supplier_registration_applications
  for update using (is_brand_member(brand_id)) with check (is_brand_member(brand_id));
drop policy if exists sra_no_direct_insert on supplier_registration_applications;
create policy sra_no_direct_insert on supplier_registration_applications for insert with check (false);

-- coverage: brand-scoped via denormalized brand_id (composite FKs enforce consistency)
drop policy if exists adc_member_read on application_document_coverage;
create policy adc_member_read on application_document_coverage
  for select using (is_brand_member(brand_id));
drop policy if exists adc_member_insert on application_document_coverage;
create policy adc_member_insert on application_document_coverage
  for insert with check (is_brand_member(brand_id));
drop policy if exists adc_member_update on application_document_coverage;
create policy adc_member_update on application_document_coverage
  for update using (is_brand_member(brand_id)) with check (is_brand_member(brand_id));
drop policy if exists adc_member_delete on application_document_coverage;
create policy adc_member_delete on application_document_coverage
  for delete using (is_brand_member(brand_id));

-- events: opportunity-level (brand_id null) readable by any member;
-- application-level strictly brand-scoped; append via service role
drop policy if exists sre_member_read on supplier_registration_events;
create policy sre_member_read on supplier_registration_events
  for select using (
    (brand_id is null and exists (select 1 from memberships m where m.user_id = auth.uid()))
    or (brand_id is not null and is_brand_member(brand_id))
  );
drop policy if exists sre_no_writes on supplier_registration_events;
create policy sre_no_writes on supplier_registration_events for insert with check (false);
