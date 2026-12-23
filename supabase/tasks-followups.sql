-- ============================================================================
-- Meridian CRM — Tasks and Team Follow-ups tables
--
-- Run AFTER record-ownership.sql:
-- Supabase dashboard → SQL Editor → New query → paste → Run. Safe to re-run.
--
-- Same rules as accounts, contacts, leads and deals:
--
--   | Action                     | Who                                              |
--   |----------------------------|--------------------------------------------------|
--   | See a record               | only the user who created it (every role)        |
--   | Edit a record              | only the user who created it                     |
--   | Delete a record            | only its creator, and only Admin, CEO or Manager |
--   | Create a record            | any active user; it belongs to them              |
--
-- Then run share-with-assignee.sql (again): it shares a task with its assignee
-- and a follow-up with its owner. Until then those names are labels only.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Tasks
-- ---------------------------------------------------------------------------
create table if not exists public.tasks (
  id           text primary key default gen_random_uuid()::text,
  title        text not null check (length(trim(title)) > 0),
  project      text not null default '',
  assigned_to  text not null default '',
  status       text not null default 'To Do',
  priority     text not null default 'Medium',
  extra        jsonb not null default '{}'::jsonb,
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists tasks_created_by_idx on public.tasks (created_by);
create index if not exists tasks_created_at_idx on public.tasks (created_at desc);

-- ---------------------------------------------------------------------------
-- Team follow-ups
-- ---------------------------------------------------------------------------
create table if not exists public.follow_ups (
  id          text primary key default gen_random_uuid()::text,
  title       text not null check (length(trim(title)) > 0),
  contact     text not null default '',
  company     text not null default '',
  owner       text not null default '',
  status      text not null default 'Open',
  priority    text not null default 'Medium',
  extra       jsonb not null default '{}'::jsonb,
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists follow_ups_created_by_idx on public.follow_ups (created_by);
create index if not exists follow_ups_created_at_idx on public.follow_ups (created_at desc);

-- ---------------------------------------------------------------------------
-- Triggers, grants and access rules: own records only
-- (set_updated_at is from schema.sql, set_record_owner from record-ownership.sql)
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['tasks', 'follow_ups'] loop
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

notify pgrst, 'reload schema';
