-- 0011_manufacturer_matching.sql
-- Stage 3d: manufacturer capabilities + supplier matching (design v2 §8, §13).
--
-- manufacturer_capabilities: SHARED intelligence — what a manufacturer can
--   produce, with evidence. Member read, service-role write.
-- supplier_matches: BRAND-SCOPED decisions over that shared data — each
--   brand evaluates the same manufacturer independently; human review
--   status is preserved on every re-score (FIX-1 pattern).
--
-- All capability data is evidence-bound (source_id NOT NULL); nothing is
-- invented. No paid APIs, no email.

-- ── manufacturer_capabilities (shared) ──────────────────────────────────
create table if not exists manufacturer_capabilities (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  category_slug text not null references product_categories(slug),
  -- factory identity, certifications, capacity, MOQ, lead time,
  -- packaging, shipping options — all as evidenced
  attributes jsonb not null default '{}'::jsonb,
  source_id uuid not null references sources(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, category_slug, source_id)
);
create index if not exists idx_mc_category on manufacturer_capabilities (category_slug);
create index if not exists idx_mc_company on manufacturer_capabilities (company_id);

-- ── supplier_matches (brand-scoped) ─────────────────────────────────────
create table if not exists supplier_matches (
  id uuid primary key default gen_random_uuid(),
  requirement_id uuid not null references product_requirements(id) on delete cascade,
  manufacturer_company_id uuid not null references companies(id) on delete cascade,
  brand_id uuid not null references brands(id) on delete cascade,
  match_score numeric,                    -- 0–100, explainable; null until scored
  match_explanation jsonb not null default '{}'::jsonb,
  price_position text check (price_position in ('below_target','at_target','above_target','unknown')),
  quality_notes text,
  compliance_notes text,
  delivery_notes text,
  -- human decision — preserved on re-score (driver select-then-write)
  status text not null default 'new' check (status in ('new','reviewed','dismissed','accepted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (requirement_id, manufacturer_company_id, brand_id)
);
create index if not exists idx_sm_brand on supplier_matches (brand_id, status);
create index if not exists idx_sm_requirement on supplier_matches (requirement_id);

-- ── RLS ─────────────────────────────────────────────────────────────────
alter table manufacturer_capabilities enable row level security;
alter table supplier_matches enable row level security;

-- capabilities: shared intelligence — any member reads, service writes
drop policy if exists mc_member_read on manufacturer_capabilities;
create policy mc_member_read on manufacturer_capabilities
  for select using (exists (select 1 from memberships m where m.user_id = auth.uid()));
drop policy if exists mc_no_writes on manufacturer_capabilities;
create policy mc_no_writes on manufacturer_capabilities for insert with check (false);

-- matches: strictly brand-scoped; members update only their own brand's
-- review status (same pattern as supplier_registration_brand_relevance)
drop policy if exists sm_member_read on supplier_matches;
create policy sm_member_read on supplier_matches
  for select using (is_brand_member(brand_id));
drop policy if exists sm_member_write on supplier_matches;
create policy sm_member_write on supplier_matches
  for update using (is_brand_member(brand_id)) with check (is_brand_member(brand_id));
drop policy if exists sm_no_direct_insert on supplier_matches;
create policy sm_no_direct_insert on supplier_matches for insert with check (false);
drop policy if exists sm_no_direct_delete on supplier_matches;
create policy sm_no_direct_delete on supplier_matches for delete using (false);
