-- ============================================================================
-- Meridian CRM — table for Reminders (with checklists)
--
-- Run AFTER record-ownership.sql and share-with-assignee.sql:
-- Supabase dashboard → SQL Editor → New query → paste → Run. Safe to re-run.
--
-- Every field of a reminder is kept in the extra column. A reminder is seen
-- only by the user who created it and by the person it is for (matched by
-- full name, like Tasks). Delete: only its creator, and only Admin, CEO or
-- Manager — same as every other table.
-- ============================================================================

do $$
declare
  t text;
begin
  foreach t in array array['reminders'] loop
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

-- Reminders: the person a reminder is for can also see and update it
-- (so it can ring for them, be snoozed and completed).
-- app_user_name() is from share-with-assignee.sql.
drop policy if exists "reminders_select_own" on public.reminders;
drop policy if exists "reminders_update_own" on public.reminders;
drop policy if exists "reminders_select_own_or_assigned" on public.reminders;
drop policy if exists "reminders_update_own_or_assigned" on public.reminders;

create policy "reminders_select_own_or_assigned" on public.reminders
  for select to authenticated
  using (public.app_role() is not null
         and (created_by = auth.uid()
              or lower(trim(extra->>'assignee')) = public.app_user_name()));

create policy "reminders_update_own_or_assigned" on public.reminders
  for update to authenticated
  using (public.app_role() is not null
         and (created_by = auth.uid()
              or lower(trim(extra->>'assignee')) = public.app_user_name()))
  with check (created_by = auth.uid()
              or lower(trim(extra->>'assignee')) = public.app_user_name());

notify pgrst, 'reload schema';
