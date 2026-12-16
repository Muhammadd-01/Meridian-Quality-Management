-- ============================================================================
-- Meridian CRM — every user sees only their own accounts, contacts, leads
-- and deals
--
-- Run AFTER roles.sql and users-update.sql:
-- Supabase dashboard → SQL Editor → New query → paste → Run. Safe to re-run.
--
-- BEFORE RUNNING: put your sign-in email on the line marked >>> below.
-- Records saved before this change that have no owner are given to that
-- account, so none of your existing data disappears. The script stops without
-- changing anything if the email is not found.
--
-- After this runs, for accounts, contacts, leads and deals:
--
--   | Action                     | Who                                              |
--   |----------------------------|--------------------------------------------------|
--   | See a record               | only the user who created it (every role)        |
--   | Edit a record              | only the user who created it                     |
--   | Delete a record            | only its creator, and only Admin, CEO or Manager |
--   | Create a record            | any active user; it belongs to them              |
--
-- The owner is the user who created the record (created_by). It is set by the
-- database and cannot be changed from the app. Choosing a different "Lead
-- Owner" or "Deal Owner" in a form does not share the record.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Give records that have no owner to your account
-- ---------------------------------------------------------------------------
do $$
declare
  -- >>> your sign-in email:
  owner_email text := 'you@example.com';
  owner_id uuid;
  t text;
begin
  select u.id into owner_id from auth.users u where lower(u.email) = lower(trim(owner_email));
  if owner_id is null then
    raise exception 'No account with the email "%". Put your sign-in email on the line marked >>> and run again.', owner_email;
  end if;

  foreach t in array array['accounts', 'contacts', 'leads', 'deals'] loop
    execute format('update public.%I set created_by = $1 where created_by is null', t) using owner_id;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. The database always sets the owner: the creator on insert, unchanged after
-- ---------------------------------------------------------------------------
create or replace function public.set_record_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.created_by := auth.uid();
    end if;
  else
    new.created_by := old.created_by;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Access rules: own records only
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['accounts', 'contacts', 'leads', 'deals'] loop
    execute format('drop trigger if exists %I_set_owner on public.%I', t, t);
    execute format('create trigger %I_set_owner before insert or update on public.%I
                    for each row execute function public.set_record_owner()', t, t);

    -- rules from schema.sql and roles.sql
    execute format('drop policy if exists "%s_select_authenticated" on public.%I', t, t);
    execute format('drop policy if exists "%s_insert_authenticated" on public.%I', t, t);
    execute format('drop policy if exists "%s_update_authenticated" on public.%I', t, t);
    execute format('drop policy if exists "%s_delete_authenticated" on public.%I', t, t);
    execute format('drop policy if exists "%s_select_by_role" on public.%I', t, t);
    execute format('drop policy if exists "%s_insert_by_role" on public.%I', t, t);
    execute format('drop policy if exists "%s_update_by_role" on public.%I', t, t);
    execute format('drop policy if exists "%s_delete_by_role" on public.%I', t, t);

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

-- Check the result (records per owner):
-- select p.email, count(*) from public.leads l left join public.profiles p on p.id = l.created_by group by p.email;
