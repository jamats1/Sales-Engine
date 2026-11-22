-- Phase 7, Task 4/5: genuinely individual, AI-written emails per company —
-- distinct from the existing campaign sequence-step model (one shared
-- template + merge-fields at send time). A draft here is never sent
-- directly: campaigns/send-actions must read approved drafts, never write
-- them, and nothing in this table implies permission to send.
create table if not exists personalized_email_drafts (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  company_id uuid not null references companies(id) on delete cascade,
  contact_id uuid references contacts(id) on delete set null,
  campaign_id uuid references email_campaigns(id) on delete set null,
  subject text not null,
  body text not null,
  basis text not null,
  review_status text not null default 'pending' check (review_status in ('pending', 'approved', 'rejected', 'edited')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  generated_at timestamptz not null default now()
);
create index if not exists idx_ped_brand_company on personalized_email_drafts(brand_id, company_id);
create index if not exists idx_ped_brand_campaign on personalized_email_drafts(brand_id, campaign_id);

alter table personalized_email_drafts enable row level security;
drop policy if exists ped_member_read on personalized_email_drafts;
create policy ped_member_read on personalized_email_drafts
  for select using (is_brand_member(brand_id));
drop policy if exists ped_admin_write on personalized_email_drafts;
create policy ped_admin_write on personalized_email_drafts
  for insert with check (is_brand_admin(brand_id));
drop policy if exists ped_admin_update on personalized_email_drafts;
create policy ped_admin_update on personalized_email_drafts
  for update using (is_brand_admin(brand_id)) with check (is_brand_admin(brand_id));
drop policy if exists ped_admin_delete on personalized_email_drafts;
create policy ped_admin_delete on personalized_email_drafts
  for delete using (is_brand_admin(brand_id));
