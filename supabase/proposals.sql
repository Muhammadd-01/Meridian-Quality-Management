-- ============================================================================
-- Meridian CRM — Proposals page: folders of proposals, with notes
--
-- Run AFTER schema.sql and record-ownership.sql:
-- Supabase dashboard → SQL Editor → New query → paste → Run. Safe to re-run.
-- Adds two tables and a private storage bucket; changes no existing data.
--
--   proposal_folders  a folder: name, colour and its notes ([{ id, text, by, at }])
--   proposals         one proposal in a folder: title, client, a link and/or a file,
--                     and its notes
--
-- Same rules as the CRM's other records:
--
--   | Action                       | Who                                              |
--   |------------------------------|--------------------------------------------------|
--   | See a folder or proposal     | only the user who created it (every role)        |
--   | Create, edit                 | any active user, on their own records            |
--   | Delete                       | only its creator, and only Admin, CEO or Manager |
--
-- Files live in the PRIVATE bucket "proposal-files" as <proposal id>/<file>.
-- They are opened through links that stop working after 5 minutes, never public
-- URLs. Only the proposal's creator adds or removes its file; anyone who can see
-- the proposal can open it. PDF, DOC, DOCX, PPTX and XLSX, up to 4 MB each.
-- ============================================================================

begin;

do $$
declare
  t text;
begin
  foreach t in array array['proposal_folders', 'proposals'] loop
    execute format('create table if not exists public.%I (
                      id          text primary key default gen_random_uuid()::text,
                      extra       jsonb not null default ''{}''::jsonb,
                      created_by  uuid default auth.uid() references auth.users (id) on delete set null,
                      created_at  timestamptz not null default now(),
                      updated_at  timestamptz not null default now()
                    )', t);
    execute format('create index if not exists %I on public.%I (created_by)', t || '_created_by_idx', t);
    execute format('create index if not exists %I on public.%I (created_at desc)', t || '_created_at_idx', t);

    -- set_updated_at is from schema.sql, set_record_owner from record-ownership.sql
    execute format('drop trigger if exists %I_set_updated_at on public.%I', t, t);
    execute format('create trigger %I_set_updated_at before update on public.%I
                    for each row execute function public.set_updated_at()', t, t);
    execute format('drop trigger if exists %I_set_owner on public.%I', t, t);
    execute format('create trigger %I_set_owner before insert or update on public.%I
                    for each row execute function public.set_record_owner()', t, t);

    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);

    execute format('drop policy if exists "%s_select_own" on public.%I', t, t);
    execute format('drop policy if exists "%s_insert_own" on public.%I', t, t);
    execute format('drop policy if exists "%s_update_own" on public.%I', t, t);
    execute format('drop policy if exists "%s_delete_own" on public.%I', t, t);

    execute format('create policy "%s_select_own" on public.%I
                    for select to authenticated
                    using (public.app_role() is not null and created_by = auth.uid())', t, t);
    execute format('create policy "%s_insert_own" on public.%I
                    for insert to authenticated
                    with check (public.app_role() is not null and created_by = auth.uid())', t, t);
    execute format('create policy "%s_update_own" on public.%I
                    for update to authenticated
                    using (public.app_role() is not null and created_by = auth.uid())
                    with check (created_by = auth.uid())', t, t);
    execute format('create policy "%s_delete_own" on public.%I
                    for delete to authenticated
                    using (public.app_role() in (''Admin'', ''CEO'', ''Manager'') and created_by = auth.uid())', t, t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Files
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('proposal-files', 'proposal-files', false, 4194304, array[
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "proposal_files_read" on storage.objects;
drop policy if exists "proposal_files_insert" on storage.objects;
drop policy if exists "proposal_files_update" on storage.objects;
drop policy if exists "proposal_files_delete" on storage.objects;

-- objects.name is written in full: inside "from public.proposals p" a bare name is ambiguous.
create policy "proposal_files_read" on storage.objects
  for select to authenticated
  using (bucket_id = 'proposal-files'
         and public.app_role() is not null
         and exists (select 1 from public.proposals p where p.id = (storage.foldername(objects.name))[1]));

create policy "proposal_files_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'proposal-files'
              and public.app_role() is not null
              and exists (select 1 from public.proposals p
                          where p.id = (storage.foldername(objects.name))[1] and p.created_by = auth.uid()));

create policy "proposal_files_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'proposal-files'
         and public.app_role() is not null
         and exists (select 1 from public.proposals p
                     where p.id = (storage.foldername(objects.name))[1] and p.created_by = auth.uid()))
  with check (bucket_id = 'proposal-files'
              and exists (select 1 from public.proposals p
                          where p.id = (storage.foldername(objects.name))[1] and p.created_by = auth.uid()));

create policy "proposal_files_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'proposal-files'
         and public.app_role() is not null
         and exists (select 1 from public.proposals p
                     where p.id = (storage.foldername(objects.name))[1] and p.created_by = auth.uid()));

notify pgrst, 'reload schema';

commit;

-- To check: select id, public, file_size_limit from storage.buckets where id = 'proposal-files';
