-- ============================================================================
-- Meridian CRM — share tasks and follow-ups with the person they are assigned to
--
-- Run AFTER tasks-followups.sql:
-- Supabase dashboard → SQL Editor → New query → paste → Run. Safe to re-run.
--
-- After this runs, for tasks and follow-ups:
--
--   | Action          | Who                                                         |
--   |-----------------|-------------------------------------------------------------|
--   | See a record    | its creator, and the user it is assigned to                 |
--   | Edit a record   | its creator, and the user it is assigned to                 |
--   | Delete a record | only its creator, and only Admin, CEO or Manager            |
--   | Create a record | any active user; it belongs to them                         |
--
-- "Assigned to" means: the task's Assignee, or the follow-up's Owner, is the
-- user's full name (as on the Users page; case and outer spaces are ignored).
-- The assignee cannot hand a record over to someone else: only its creator can.
-- Two users with the same full name would see each other's assigned records.
-- ============================================================================

-- The signed-in user's full name, or null when they have no active profile.
-- security definer so policies can call it without recursing into profiles RLS.
create or replace function public.app_user_name()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select nullif(lower(trim(p.full_name)), '') from public.profiles p where p.id = auth.uid() and p.is_active
$$;

revoke execute on function public.app_user_name() from public, anon;
grant execute on function public.app_user_name() to authenticated;

do $$
declare
  t text;
  col text;
begin
  foreach t in array array['tasks', 'follow_ups'] loop
    col := case t when 'tasks' then 'assigned_to' else 'owner' end;

    execute format('drop policy if exists "%s_select_own" on public.%I', t, t);
    execute format('drop policy if exists "%s_update_own" on public.%I', t, t);
    execute format('drop policy if exists "%s_select_own_or_assigned" on public.%I', t, t);
    execute format('drop policy if exists "%s_update_own_or_assigned" on public.%I', t, t);

    execute format('create policy "%s_select_own_or_assigned" on public.%I
                    for select to authenticated
                    using (public.app_role() is not null
                           and (created_by = auth.uid() or lower(trim(%I)) = public.app_user_name()))', t, t, col);
    execute format('create policy "%s_update_own_or_assigned" on public.%I
                    for update to authenticated
                    using (public.app_role() is not null
                           and (created_by = auth.uid() or lower(trim(%I)) = public.app_user_name()))
                    with check (created_by = auth.uid() or lower(trim(%I)) = public.app_user_name())', t, t, col, col);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
