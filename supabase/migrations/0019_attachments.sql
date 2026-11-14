-- Email attachments (Phase 4, item #3 - final piece; confirmed absent in
-- the original review). Metadata lives in this table; the actual file
-- bytes live in a private Storage bucket, referenced by storage_path -
-- never inline in Postgres. All reads/writes to the bucket go through the
-- service-role repository methods (createAttachment/getAttachmentData),
-- which do their own brand-membership check before ever touching a file -
-- same pattern already used for mailbox credentials ("service-role only,
-- deliberately no select policy"), so this bucket is never public and no
-- client-side code talks to Storage directly.
insert into storage.buckets (id, name, public)
values ('email-attachments', 'email-attachments', false)
on conflict (id) do nothing;

create table if not exists email_attachments (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references email_messages(id) on delete cascade,
  filename text not null,
  content_type text not null,
  size_bytes integer not null,
  storage_path text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_email_attachments_message on email_attachments(message_id);

alter table email_attachments enable row level security;
drop policy if exists email_attachments_member on email_attachments;
create policy email_attachments_member on email_attachments for all
  using (exists (select 1 from email_messages m where m.id = message_id and is_brand_member(m.brand_id)))
  with check (exists (select 1 from email_messages m where m.id = message_id and is_brand_member(m.brand_id)));
