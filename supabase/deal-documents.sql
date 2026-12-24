-- ============================================================================
-- Meridian CRM — proposal, quotation and purchase-order documents on deals
--
-- Run AFTER schema.sql and record-ownership.sql:
-- Supabase dashboard → SQL Editor → New query → paste → Run. Safe to re-run.
-- Changes no tables and no existing data: it only adds a storage bucket and its rules.
--
-- Files live in the PRIVATE bucket "deal-documents" as <deal id>/<kind>/<file>,
-- where kind is proposal, quotation or po. There are no public links: the API
-- hands out links that stop working after 5 minutes.
--
--   | Action                        | Who                                               |
--   |-------------------------------|---------------------------------------------------|
--   | Open a deal's documents       | anyone who can see the deal (today: its creator)   |
--   | Add, replace or remove them   | only the user who created the deal                 |
--   | Anything, when deactivated    | nobody                                             |
--
-- "Can see the deal" is checked against public.deals under its own Row Level
-- Security, so if deal sharing changes later, document access follows it.
-- PDF, DOC and DOCX only, up to 4 MB each (the API checks the file content too).
-- The rules write objects.name in full: inside "select ... from public.deals d" a bare
-- "name" would mean the deal's name, not the file's.
-- ============================================================================

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('deal-documents', 'deal-documents', false, 4194304, array[
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "deal_documents_read" on storage.objects;
drop policy if exists "deal_documents_insert" on storage.objects;
drop policy if exists "deal_documents_update" on storage.objects;
drop policy if exists "deal_documents_delete" on storage.objects;

-- Read: the deal is visible to this user (deals' own rules decide).
create policy "deal_documents_read" on storage.objects
  for select to authenticated
  using (bucket_id = 'deal-documents'
         and public.app_role() is not null
         and exists (select 1 from public.deals d where d.id = (storage.foldername(objects.name))[1]));

-- Write: only the deal's creator, the same person who may edit the deal.
create policy "deal_documents_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'deal-documents'
              and public.app_role() is not null
              and (storage.foldername(objects.name))[2] in ('proposal', 'quotation', 'po')
              and exists (select 1 from public.deals d
                          where d.id = (storage.foldername(objects.name))[1] and d.created_by = auth.uid()));

create policy "deal_documents_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'deal-documents'
         and public.app_role() is not null
         and exists (select 1 from public.deals d
                     where d.id = (storage.foldername(objects.name))[1] and d.created_by = auth.uid()))
  with check (bucket_id = 'deal-documents'
              and (storage.foldername(objects.name))[2] in ('proposal', 'quotation', 'po')
              and exists (select 1 from public.deals d
                          where d.id = (storage.foldername(objects.name))[1] and d.created_by = auth.uid()));

create policy "deal_documents_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'deal-documents'
         and public.app_role() is not null
         and exists (select 1 from public.deals d
                     where d.id = (storage.foldername(objects.name))[1] and d.created_by = auth.uid()));

commit;

-- To check: select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'deal-documents';
