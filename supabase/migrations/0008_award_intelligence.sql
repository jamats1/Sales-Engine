-- 0008_award_intelligence.sql
-- Stage 3a: Tender & Award Intelligence + Buyer/Contractor Intelligence.
-- Design: docs/block-3-design.md (v2, approved dc5de2e).
--
-- Five new shared tables (contract_awards, award_lots, company_roles,
-- product_categories, product_requirements) + research_tasks queue +
-- contacts buyer-authority columns with DB-enforced evidence requirements +
-- unique(id, brand_id) on contacts (composite FK target for Stage 3b).
--
-- Identity & dedupe (design §3): app-computed identity keys, NOT source_id:
--   contract_awards: unique(portal, identity_key)  — tier1 portal_award_id /
--     tier2 notice_ref+institution / tier3 fallback hash (portal|tender|title|date)
--   award_lots:      unique(award_id, lot_key)     — lot_number + normalized
--     winner name: distinct lots never collapse; identical re-ingestion dedupes.
-- All new tables: RLS enabled, member read, service-role write (tender pattern).

-- ── contract_awards: the NOTICE ─────────────────────────────────────────
create table if not exists contract_awards (
  id uuid primary key default gen_random_uuid(),
  portal text not null,
  identity_key text not null,             -- app-computed tier key (see above)
  portal_award_id text,
  notice_ref text,
  tender_id uuid references tenders(id) on delete set null,
  title text not null,
  institution text not null,
  country_code char(2),
  total_value numeric,                    -- published totals only; never our revenue
  currency text,
  published_at date,
  source_id uuid not null references sources(id) on delete restrict,
  raw jsonb not null default '{}'::jsonb,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (portal, identity_key)
);
create index if not exists idx_contract_awards_tender on contract_awards (tender_id);
create index if not exists idx_contract_awards_country on contract_awards (country_code, published_at);

-- ── award_lots: the AWARDED WORK (multi-winner, multi-lot) ──────────────
create table if not exists award_lots (
  id uuid primary key default gen_random_uuid(),
  award_id uuid not null references contract_awards(id) on delete cascade,
  lot_key text not null,                  -- app-computed: lot_number|lower(trim(winner_name_raw))
  lot_number text,
  title text,
  scope text,
  winner_company_id uuid references companies(id) on delete set null,  -- null = UNRESOLVED
  winner_name_raw text,                   -- exactly as published; never guessed
  winner_resolved_at timestamptz,
  lot_value numeric,
  currency text,
  contract_duration text,
  awarded_at date,
  source_id uuid references sources(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (award_id, lot_key)
);
create index if not exists idx_award_lots_winner on award_lots (winner_company_id);
create index if not exists idx_award_lots_unresolved on award_lots (award_id) where winner_company_id is null;

-- ── company_roles: evidence-backed company roles ────────────────────────
create table if not exists company_roles (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  role text not null check (role in (
    'prime_contractor','tender_winner','project_developer','distributor',
    'importer','wholesaler','corporate_procurement','institutional_purchasing',
    'manufacturer')),
  source_id uuid not null references sources(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (company_id, role, source_id)
);
create index if not exists idx_company_roles_role on company_roles (role, company_id);

-- ── product_categories: configurable category registry ──────────────────
create table if not exists product_categories (
  slug text primary key,
  label text not null,
  brand_relevance jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ── product_requirements: what a buyer needs to source ──────────────────
create table if not exists product_requirements (
  id uuid primary key default gen_random_uuid(),
  identity_key text not null unique,      -- app-computed: buyer|category|description|lot
  buyer_company_id uuid not null references companies(id) on delete cascade,
  award_lot_id uuid references award_lots(id) on delete set null,
  category_slug text not null references product_categories(slug),
  description text not null,
  specifications jsonb not null default '{}'::jsonb,
  quantity numeric,                       -- null unless published — never invented
  unit text,
  target_price numeric,                   -- null unless published
  currency text,
  target_delivery_date date,
  demand_class text not null check (demand_class in
    ('confirmed','publicly_announced','inferred','potential')),
  source_id uuid not null references sources(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_product_requirements_buyer on product_requirements (buyer_company_id, demand_class);
create index if not exists idx_product_requirements_lot on product_requirements (award_lot_id);

-- ── research_tasks: award-triggered research queue (discovery_jobs pattern) ──
create table if not exists research_tasks (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('award_buyer_research')),
  company_id uuid references companies(id) on delete cascade,
  award_lot_id uuid references award_lots(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','running','done','failed')),
  payload jsonb not null default '{}'::jsonb,
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, award_lot_id)             -- one research task per lot
);

-- ── contacts: buyer-authority columns (additive; existing rows untouched) ──
alter table contacts add column if not exists published_title text;
alter table contacts add column if not exists authority_class text;
alter table contacts add column if not exists authority_confidence text;
alter table contacts add column if not exists authority_source_id uuid references sources(id) on delete set null;
alter table contacts add column if not exists authority_classified_at timestamptz;
alter table contacts add column if not exists authority_verified_at timestamptz;

-- DB-enforced evidence requirements (design §5):
--   classification requires a source + classification timestamp;
--   decision_maker additionally requires the published title.
alter table contacts drop constraint if exists contacts_authority_class_values;
alter table contacts add constraint contacts_authority_class_values
  check (authority_class is null or authority_class in
    ('decision_maker','influencer','gatekeeper','generic'));
alter table contacts drop constraint if exists contacts_authority_confidence_values;
alter table contacts add constraint contacts_authority_confidence_values
  check (authority_confidence is null or authority_confidence in ('low','medium','high'));
alter table contacts drop constraint if exists contacts_authority_needs_evidence;
alter table contacts add constraint contacts_authority_needs_evidence
  check (authority_class is null or
    (authority_source_id is not null and authority_classified_at is not null));
alter table contacts drop constraint if exists contacts_dm_needs_title;
alter table contacts add constraint contacts_dm_needs_title
  check (authority_class is distinct from 'decision_maker' or published_title is not null);

-- Composite FK target for Stage 3b (opportunity → primary_contact).
create unique index if not exists contacts_id_brand_uniq on contacts (id, brand_id);

-- ── RLS: shared intelligence — member read, service-role write ──────────
alter table contract_awards enable row level security;
alter table award_lots enable row level security;
alter table company_roles enable row level security;
alter table product_categories enable row level security;
alter table product_requirements enable row level security;
alter table research_tasks enable row level security;

drop policy if exists ca_member_read on contract_awards;
create policy ca_member_read on contract_awards
  for select using (exists (select 1 from memberships m where m.user_id = auth.uid()));
drop policy if exists al_member_read on award_lots;
create policy al_member_read on award_lots
  for select using (exists (select 1 from memberships m where m.user_id = auth.uid()));
drop policy if exists cr_member_read on company_roles;
create policy cr_member_read on company_roles
  for select using (exists (select 1 from memberships m where m.user_id = auth.uid()));
drop policy if exists pc_member_read on product_categories;
create policy pc_member_read on product_categories
  for select using (exists (select 1 from memberships m where m.user_id = auth.uid()));
drop policy if exists pr_member_read on product_requirements;
create policy pr_member_read on product_requirements
  for select using (exists (select 1 from memberships m where m.user_id = auth.uid()));
drop policy if exists rt_member_read on research_tasks;
create policy rt_member_read on research_tasks
  for select using (exists (select 1 from memberships m where m.user_id = auth.uid()));

-- ── Seed: 12 configurable product categories (design §7) ────────────────
insert into product_categories (slug, label, brand_relevance) values
  ('industrial-machinery',        'Industrial machinery',                 '{"soley-b2b": ["machinery","machine tools","pumps","valves","compressors","generators","conveyors"]}'),
  ('construction-materials',      'Construction materials',               '{"soley-b2b": ["cement","concrete","bricks","steel","roofing","pipes","aggregates"]}'),
  ('agricultural-inputs',         'Agricultural machinery and inputs',    '{"soley-b2b": ["tractors","harvesters","irrigation","fertilizer","seeds","greenhouse"]}'),
  ('solar-electrical',            'Solar and electrical equipment',       '{"soley-b2b": ["solar","pv panels","inverters","batteries","transformers","cabling"]}'),
  ('automotive-parts-tyres',      'Automotive parts and tyres',           '{"soley-b2b": ["auto parts","spare parts","tyres","brakes","filters","batteries"]}'),
  ('pharmaceuticals-healthcare',  'Pharmaceuticals and healthcare products','{"soley-b2b": ["pharmaceuticals","medication","vaccines","healthcare products"]}'),
  ('medical-consumables',         'Medical consumables',                  '{"soley-b2b": ["syringes","gloves","bandages","diagnostics","laboratory consumables"]}'),
  ('furniture-homeware',          'Furniture and homeware',               '{"huanda-shop": ["furniture","chairs","tables","homeware","bedding","kitchenware","storage"]}'),
  ('electronics',                 'Electronics',                          '{"soley-b2b": ["electronics","electrical devices"]}'),
  ('office-equipment',            'Office equipment',                     '{"huanda-shop": ["office furniture","desks","office chairs","filing","workstations"]}'),
  ('hospitality-supplies',        'Hospitality supplies',                 '{"huanda-shop": ["hotel supplies","catering equipment","hospitality","guest house"]}'),
  ('general-wholesale',           'General wholesale commodities',        '{"soley-b2b": ["industrial supplies","consumables","tools","ppe"],"huanda-shop": ["household products","cleaning materials","toiletries"]}')
on conflict (slug) do nothing;
