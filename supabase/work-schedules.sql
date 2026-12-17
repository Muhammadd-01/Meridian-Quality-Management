-- ============================================================================
-- Meridian CRM — table for Working Hours (Check-in & Check-out)
--
-- Run AFTER record-ownership.sql and share-with-assignee.sql:
-- Supabase dashboard → SQL Editor → New query → paste → Run. Safe to re-run.
--
-- A Manager, CEO or Admin sets each user's check-in and check-out time. Every
-- field is kept in the extra column; extra->>'member' is the user's full name.
-- Who can do what:
--   * set, change or remove working hours: Admin, CEO or Manager, and only
--     the ones they set themselves;
--   * see working hours: the person who set them, and the user they are for.
-- ============================================================================

do $$
declare
  t text;
begin
  foreach t in array array['work_schedules'] loop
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

-- Working hours: only Admin, CEO or Manager can set or change them; the user
-- they are for can see them. app_user_name() is from share-with-assignee.sql.
drop policy if exists "work_schedules_select_own" on public.work_schedules;
drop policy if exists "work_schedules_insert_own" on public.work_schedules;
drop policy if exists "work_schedules_update_own" on public.work_schedules;
drop policy if exists "work_schedules_select_own_or_member" on public.work_schedules;
drop policy if exists "work_schedules_insert_managers" on public.work_schedules;
drop policy if exists "work_schedules_update_managers" on public.work_schedules;

create policy "work_schedules_select_own_or_member" on public.work_schedules
  for select to authenticated
  using (public.app_role() is not null
         and (created_by = auth.uid()
              or lower(trim(extra->>'member')) = public.app_user_name()));

create policy "work_schedules_insert_managers" on public.work_schedules
  for insert to authenticated
  with check (public.app_role() in ('Admin', 'CEO', 'Manager') and created_by = auth.uid());

create policy "work_schedules_update_managers" on public.work_schedules
  for update to authenticated
  using (public.app_role() in ('Admin', 'CEO', 'Manager') and created_by = auth.uid())
  with check (created_by = auth.uid());

notify pgrst, 'reload schema';
