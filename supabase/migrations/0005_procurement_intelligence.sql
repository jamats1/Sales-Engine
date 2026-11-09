-- 0005_procurement_intelligence.sql
-- Phase E: government tender discovery + buying-signal support.
-- Tenders are brand-AGNOSTIC portal records (like companies); per-brand
-- relevance lives in tender_brand_relevance (brand-scoped, like
-- brand_companies). Idempotent.

-- ── tenders ────────────────────────────────────────────────────────────
create table if not exists tenders (
  id uuid primary key default gen_random_uuid(),
  portal text not null,                    -- etenders_za | tenders_ke | …
  portal_tender_id text not null,          -- id in the source portal
  tender_ref text,                         -- official reference number
  ocid text,                               -- open contracting id when published
  title text not null,
  description text,
  procuring_entity text not null,          -- raw issuing organization name
  company_id uuid references companies(id) on delete set null, -- matched buyer
  country_code text,
  province text,
  category text,                           -- portal category
  procurement_type text,                   -- open tender / RFP / RFQ …
  status text not null default 'published',
  published_at timestamptz,
  closing_at timestamptz,
  estimated_value numeric,
  currency text,
  tender_url text,
  contact_name text,                       -- only when explicitly published
  contact_email text,
  contact_phone text,
  raw jsonb not null default '{}'::jsonb,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Primary identity: the portal's own id.
create unique index if not exists tenders_portal_id_uniq
  on tenders (portal, portal_tender_id);
-- Dedupe by reference number + issuing organization + portal (NULL refs
-- never collide, per SQL semantics).
create unique index if not exists tenders_ref_org_uniq
  on tenders (portal, btrim(tender_ref), btrim(procuring_entity))
  where tender_ref is not null;
create index if not exists idx_tenders_closing on tenders (closing_at);
create index if not exists idx_tenders_company on tenders (company_id);

-- ── tender_documents ───────────────────────────────────────────────────
create table if not exists tender_documents (
  id uuid primary key default gen_random_uuid(),
  tender_id uuid not null references tenders(id) on delete cascade,
  file_name text,
  url text not null,
  created_at timestamptz not null default now(),
  unique (tender_id, url)
);

-- ── tender_events: lifecycle history (status changes, closing-date moves) ──
create table if not exists tender_events (
  id uuid primary key default gen_random_uuid(),
  tender_id uuid not null references tenders(id) on delete cascade,
  field text not null,
  old_value text,
  new_value text,
  observed_at timestamptz not null default now()
);
create index if not exists idx_tender_events_tender on tender_events (tender_id);

-- ── tender_brand_relevance: per-brand assessment ──────────────────────
create table if not exists tender_brand_relevance (
  id uuid primary key default gen_random_uuid(),
  tender_id uuid not null references tenders(id) on delete cascade,
  brand_id uuid not null references brands(id) on delete cascade,
  matched_categories jsonb not null default '[]'::jsonb,
  matched_keywords jsonb not null default '[]'::jsonb,
  relevance text check (relevance in ('low','medium','high')),
  explanation text,
  status text not null default 'new' check (status in ('new','reviewed','dismissed','accepted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tender_id, brand_id)
);
create index if not exists idx_tbr_brand on tender_brand_relevance (brand_id, status);

-- ── provider registry: free tender + signal providers ─────────────────
insert into provider_settings (provider, label, kind, cost_tier, enabled, cost_per_call_cents, priority, notes)
values
  ('etenders_za', 'eTenders South Africa (National Treasury)', 'discovery', 'free', true, 0, 15, 'Public JSON endpoints powering etenders.gov.za; paginated, no key.'),
  ('tenders_ke',  'PPIP Kenya (tenders.go.ke)',                'discovery', 'free', true, 0, 16, 'Public /api/active-tenders; throttled — backoff on 429.'),
  ('gdelt',       'GDELT 2.0 news events',                     'discovery', 'free', true, 0, 60, 'Free DOC API, no key; max 1 request per 5s per terms.')
on conflict (provider) do nothing;

-- ── RLS ────────────────────────────────────────────────────────────────
alter table tenders enable row level security;
alter table tender_documents enable row level security;
alter table tender_events enable row level security;
alter table tender_brand_relevance enable row level security;

-- tenders: any brand member may read; writes via service role only
drop policy if exists tenders_member_read on tenders;
create policy tenders_member_read on tenders
  for select using (
    exists (select 1 from memberships m where m.user_id = auth.uid())
  );
drop policy if exists tenders_no_direct_insert on tenders;
create policy tenders_no_direct_insert on tenders for insert with check (false);
drop policy if exists tenders_no_direct_update on tenders;
create policy tenders_no_direct_update on tenders for update using (false);
drop policy if exists tenders_no_direct_delete on tenders;
create policy tenders_no_direct_delete on tenders for delete using (false);

-- tender_documents: readable with the parent tender
drop policy if exists tender_documents_member_read on tender_documents;
create policy tender_documents_member_read on tender_documents
  for select using (
    exists (select 1 from memberships m where m.user_id = auth.uid())
  );
drop policy if exists tender_documents_no_writes on tender_documents;
create policy tender_documents_no_writes on tender_documents for insert with check (false);

-- tender_events: readable with the parent tender, append via service role
drop policy if exists tender_events_member_read on tender_events;
create policy tender_events_member_read on tender_events
  for select using (
    exists (select 1 from memberships m where m.user_id = auth.uid())
  );
drop policy if exists tender_events_no_writes on tender_events;
create policy tender_events_no_writes on tender_events for insert with check (false);

-- tender_brand_relevance: strictly brand-scoped
drop policy if exists tbr_member_read on tender_brand_relevance;
create policy tbr_member_read on tender_brand_relevance
  for select using (is_brand_member(brand_id));
drop policy if exists tbr_member_write on tender_brand_relevance;
create policy tbr_member_write on tender_brand_relevance
  for update using (is_brand_member(brand_id)) with check (is_brand_member(brand_id));
