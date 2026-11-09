-- 0009_commercial_pipeline.sql
-- Stage 3b: Commercial opportunity pipeline (design v2 §6–§9, approved dc5de2e).
--
-- Four brand-scoped tables: commercial_opportunities, opportunity_events,
-- rfqs, quotations. Brand isolation enforced at database level by composite
-- foreign keys (correction 3) — a Brand A opportunity can NEVER reference
-- Brand B's contact, RFQ, quotation or event.
--
-- Demand integrity (correction 5):
--   - estimated_value requires value_basis (DB CHECK).
--   - award/contract values never flow here (service guard + tests).
--   - demand_class changes only via the service, which logs events.
--
-- RLS: brand-member read; human decisions go through the service role so
-- stage transitions always log an event + human_decision_at (no direct
-- member writes — same discipline as the award tables).

-- ── commercial_opportunities ────────────────────────────────────────────
create table if not exists commercial_opportunities (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  buyer_company_id uuid not null references companies(id) on delete cascade,
  requirement_id uuid references product_requirements(id) on delete set null,
  award_lot_id uuid references award_lots(id) on delete set null,
  registration_opportunity_id uuid references supplier_registration_opportunities(id) on delete set null,
  primary_contact_id uuid,
  origin text not null check (origin in
    ('contract_driven','independent_demand','vendor_registration','manual')),
  stage text not null default 'discovered' check (stage in
    ('discovered','researching','qualified','contact_identified','contact_approved',
     'outreach_ready','rfq_received','sourcing','supplier_matched',
     'quotation_submitted','negotiation','purchase_order','won','lost')),
  demand_class text not null default 'potential' check (demand_class in
    ('confirmed','publicly_announced','inferred','potential')),
  estimated_value numeric,               -- OUR potential sales value only
  currency text,
  value_basis text check (value_basis in
    ('rfq','quotation','published_price','manual_estimate')),
  estimated_quantity numeric,
  target_delivery_date date,
  commercial_fit numeric,                -- 0–100, explainable, capped by demand class
  confidence numeric,                    -- 0–1, evidence completeness — separate from fit
  score_explanation jsonb not null default '{}'::jsonb,
  next_action text,
  owner_user_id uuid references profiles(id) on delete set null,
  human_decision_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (brand_id, requirement_id),     -- one opportunity per brand per requirement
  unique (id, brand_id),                 -- composite FK target
  constraint co_primary_contact_same_brand
    foreign key (primary_contact_id, brand_id)
    references contacts (id, brand_id) on delete restrict,
  constraint co_value_needs_basis
    check (estimated_value is null or value_basis is not null)
);
create index if not exists idx_co_brand_stage on commercial_opportunities (brand_id, stage);
create index if not exists idx_co_buyer on commercial_opportunities (buyer_company_id);
create index if not exists idx_co_award_lot on commercial_opportunities (award_lot_id);

-- ── opportunity_events: every state change, brand-scoped ────────────────
create table if not exists opportunity_events (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null,
  brand_id uuid not null references brands(id) on delete cascade,
  field text not null,
  old_value text,
  new_value text,
  actor_id uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint oe_opportunity_same_brand
    foreign key (opportunity_id, brand_id)
    references commercial_opportunities (id, brand_id) on delete cascade
);
create index if not exists idx_oe_opportunity on opportunity_events (opportunity_id, created_at);

-- ── rfqs: a real document/event, not a demand hint ──────────────────────
create table if not exists rfqs (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null,
  brand_id uuid not null references brands(id) on delete cascade,
  received_at timestamptz not null default now(),
  reference text,
  specifications jsonb not null default '{}'::jsonb,
  quantities jsonb not null default '{}'::jsonb,
  target_price numeric,
  currency text,
  response_deadline timestamptz,
  source_id uuid references sources(id) on delete set null,
  status text not null default 'received' check (status in
    ('received','in_preparation','responded','expired','withdrawn')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, brand_id),
  constraint rfq_opportunity_same_brand
    foreign key (opportunity_id, brand_id)
    references commercial_opportunities (id, brand_id) on delete cascade
);
create index if not exists idx_rfqs_opportunity on rfqs (opportunity_id);

-- ── quotations ──────────────────────────────────────────────────────────
create table if not exists quotations (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null,
  rfq_id uuid,
  brand_id uuid not null references brands(id) on delete cascade,
  items jsonb not null default '{}'::jsonb,
  total_amount numeric,
  currency text,
  status text not null default 'draft' check (status in
    ('draft','submitted','under_negotiation','accepted','rejected','expired')),
  submitted_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint q_opportunity_same_brand
    foreign key (opportunity_id, brand_id)
    references commercial_opportunities (id, brand_id) on delete cascade,
  constraint q_rfq_same_brand
    foreign key (rfq_id, brand_id)
    references rfqs (id, brand_id) on delete restrict
);
create index if not exists idx_quotations_opportunity on quotations (opportunity_id);

-- ── RLS: brand-member read; writes via service role only ────────────────
alter table commercial_opportunities enable row level security;
alter table opportunity_events enable row level security;
alter table rfqs enable row level security;
alter table quotations enable row level security;

drop policy if exists co_member_read on commercial_opportunities;
create policy co_member_read on commercial_opportunities
  for select using (is_brand_member(brand_id));
drop policy if exists co_no_direct_insert on commercial_opportunities;
create policy co_no_direct_insert on commercial_opportunities for insert with check (false);
drop policy if exists co_no_direct_update on commercial_opportunities;
create policy co_no_direct_update on commercial_opportunities for update using (false);
drop policy if exists co_no_direct_delete on commercial_opportunities;
create policy co_no_direct_delete on commercial_opportunities for delete using (false);

drop policy if exists oe_member_read on opportunity_events;
create policy oe_member_read on opportunity_events
  for select using (is_brand_member(brand_id));
drop policy if exists oe_no_writes on opportunity_events;
create policy oe_no_writes on opportunity_events for insert with check (false);

drop policy if exists rfq_member_read on rfqs;
create policy rfq_member_read on rfqs
  for select using (is_brand_member(brand_id));
drop policy if exists rfq_no_writes on rfqs;
create policy rfq_no_writes on rfqs for insert with check (false);

drop policy if exists q_member_read on quotations;
create policy q_member_read on quotations
  for select using (is_brand_member(brand_id));
drop policy if exists q_no_writes on quotations;
create policy q_no_writes on quotations for insert with check (false);
