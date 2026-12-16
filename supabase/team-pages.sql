-- ============================================================================
-- Meridian CRM — tables for Projects, Team, Timesheets, Check-in & Check-out,
-- Daily Tasks and Social Lead Capture
--
-- Run AFTER record-ownership.sql and share-with-assignee.sql:
-- Supabase dashboard → SQL Editor → New query → paste → Run. Safe to re-run.
--
-- Every field of these records is kept in the extra column. Same rules as
-- accounts, contacts, leads and deals:
--
--   | Action                     | Who                                              |
--   |----------------------------|--------------------------------------------------|
--   | See a record               | only the user who created it (every role)        |
--   | Edit a record              | only the user who created it                     |
--   | Delete a record            | only its creator, and only Admin, CEO or Manager |
--   | Create a record            | any active user; it belongs to them              |
--
-- Daily Tasks are also shared with the person they are assigned to (matched
-- by full name, like Tasks): the assignee can see and update the task.
-- ============================================================================

do $$
declare
  t text;
begin
  foreach t in array array['projects', 'team_members', 'timesheets', 'attendance',
                           'daily_tasks', 'captured_leads'] loop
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

-- Daily Tasks: the assignee can also see and update the task.
-- app_user_name() is from share-with-assignee.sql.
drop policy if exists "daily_tasks_select_own" on public.daily_tasks;
drop policy if exists "daily_tasks_update_own" on public.daily_tasks;
drop policy if exists "daily_tasks_select_own_or_assigned" on public.daily_tasks;
drop policy if exists "daily_tasks_update_own_or_assigned" on public.daily_tasks;

create policy "daily_tasks_select_own_or_assigned" on public.daily_tasks
  for select to authenticated
  using (public.app_role() is not null
         and (created_by = auth.uid()
              or lower(trim(extra->>'assignee')) = public.app_user_name()));

create policy "daily_tasks_update_own_or_assigned" on public.daily_tasks
  for update to authenticated
  using (public.app_role() is not null
         and (created_by = auth.uid()
              or lower(trim(extra->>'assignee')) = public.app_user_name()))
  with check (created_by = auth.uid()
              or lower(trim(extra->>'assignee')) = public.app_user_name());

notify pgrst, 'reload schema';
