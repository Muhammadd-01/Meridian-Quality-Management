-- ============================================================================
-- Meridian CRM — share records with the people they are for, by USER ID
--
-- Covers tasks, follow-ups, daily tasks, reminders, working hours and chat.
-- Replaces the earlier version, which matched people by full name: anyone could
-- rename themselves to a colleague and open that colleague's chats and records.
--
-- Run LAST, after every script that creates tables (tasks-followups.sql,
-- team-pages.sql, reminders.sql, work-schedules.sql,
-- leaves-reports-calendar-chat.sql), and again if you add one of them later:
-- Supabase dashboard → SQL Editor → New query → paste → Run. Safe to re-run.
--
-- If two active users have the same name, the script stops without changing
-- anything and names them: rename one on the Users page, then run it again.
--
-- How it works
--   * When a record is assigned to a name, the database looks up that user once
--     and stores their id in public.record_access. Access depends on that id.
--   * Changing your name never gives you access to anything. Your new name is
--     written into the records already shared with you, so you keep them.
--   * Two active users cannot have the same name.
--   * A name that is not a user gives nobody access. If that person gets an
--     account later, choose them again on the record.
--
--   | Action          | Who                                                         |
--   |-----------------|-------------------------------------------------------------|
--   | See a record    | its creator, and the user(s) it is for                      |
--   | Edit a record   | its creator, and the assignee (not working hours or chats)  |
--   | Assign it to    | only its creator                                            |
--   |  someone else   |                                                             |
--   | Delete a record | only its creator, and only Admin, CEO or Manager            |
-- ============================================================================

begin;

-- How names are compared: case and extra spaces are ignored.
create or replace function public.person_key(name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(lower(trim(regexp_replace(coalesce(name, ''), '\s+', ' ', 'g'))), '')
$$;

do $$
declare
  repeated text;
begin
  select string_agg(d.people, '; ') into repeated
  from (select string_agg(p.full_name || ' <' || p.email || '>', ', ') as people
        from public.profiles p
        where p.is_active and public.person_key(p.full_name) is not null
        group by public.person_key(p.full_name)
        having count(*) > 1) d;
  if repeated is not null then
    raise exception 'These active users have the same name: %. Rename or deactivate one on the Users page, then run this again.', repeated;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. Two active users cannot have the same name
-- ---------------------------------------------------------------------------
create or replace function public.guard_unique_name()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  k text := public.person_key(new.full_name);
begin
  if not new.is_active or k is null then return new; end if;
  if tg_op = 'UPDATE' and old.is_active and public.person_key(old.full_name) = k then return new; end if;

  perform pg_advisory_xact_lock(hashtext('meridian-unique-name')); -- one name change at a time
  if exists (select 1 from public.profiles p
             where p.id <> new.id and p.is_active and public.person_key(p.full_name) = k) then
    -- MR001 is explained to people by the API (SupabaseErrors.cs)
    raise exception 'Another user already has this name.' using errcode = 'MR001';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_unique_name on public.profiles;
create trigger profiles_unique_name before insert or update on public.profiles
  for each row execute function public.guard_unique_name();

-- ---------------------------------------------------------------------------
-- 2. Which user may open which shared record. Written only by the triggers
--    below; nobody can read or change it through the API.
-- ---------------------------------------------------------------------------
create table if not exists public.record_access (
  table_name  text not null,
  record_id   text not null,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  name_key    text not null,  -- the name on the record that stands for this user
  primary key (table_name, record_id, user_id)
);
create index if not exists record_access_user_idx on public.record_access (user_id, table_name);

alter table public.record_access enable row level security;
revoke all on public.record_access from public, anon, authenticated;

-- Ids of the records in one table that are shared with the signed-in user.
create or replace function public.shared_record_ids(p_table text)
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select a.record_id from public.record_access a
  where a.user_id = auth.uid() and a.table_name = p_table and public.app_role() is not null
$$;

revoke execute on function public.shared_record_ids(text) from public, anon;
grant execute on function public.shared_record_ids(text) to authenticated;

-- The one user a name stands for (active users first), or null.
create or replace function public.user_for_name(k text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  with matches as (
    select p.id, p.is_active from public.profiles p where public.person_key(p.full_name) = k
  ), best as (
    select m.id from matches m where m.is_active or not exists (select 1 from matches where is_active)
  )
  select case when count(*) = 1 then (array_agg(b.id))[1] end from best b
$$;

-- The names a record is for.
create or replace function public.record_people(p_table text, r jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(distinct public.person_key(n)) filter (where public.person_key(n) is not null), '{}')
  from (
    select case p_table
             when 'tasks' then r ->> 'assigned_to'
             when 'follow_ups' then r ->> 'owner'
             when 'work_schedules' then r -> 'extra' ->> 'member'
             when 'chat_conversations' then null
             else r -> 'extra' ->> 'assignee'
           end as n
    union all
    -- a daily task is also for its owner (daily-task-assignments.sql)
    select r -> 'extra' ->> 'owner' where p_table = 'daily_tasks'
    union all
    select jsonb_array_elements_text(case when p_table = 'chat_conversations'
                                           and jsonb_typeof(r -> 'extra' -> 'members') = 'array'
                                          then r -> 'extra' -> 'members' else '[]'::jsonb end)
  ) names
$$;

-- Keeps record_access in step with the names on a record.
create or replace function public.sync_record_access()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  people text[];
  before text[] := '{}';
  k text;
  uid uuid;
  changed boolean := false;
begin
  if tg_op = 'DELETE' then
    delete from public.record_access where table_name = tg_table_name and record_id = old.id;
    return null;
  end if;

  people := public.record_people(tg_table_name, to_jsonb(new));
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id then
      raise exception 'The id of a record cannot be changed.' using errcode = '42501';
    end if;
    before := public.record_people(tg_table_name, to_jsonb(old));
    if people = before then return null; end if;
  end if;

  delete from public.record_access
   where table_name = tg_table_name and record_id = new.id and name_key <> all (people);
  changed := found;

  -- Only names added by this change are looked up, so a name that meant nobody
  -- (or somebody else) earlier can never be claimed by renaming yourself.
  foreach k in array people loop
    continue when k = any (before)
      or exists (select 1 from public.record_access
                 where table_name = tg_table_name and record_id = new.id and name_key = k);
    uid := public.user_for_name(k);
    if uid is not null then
      insert into public.record_access (table_name, record_id, user_id, name_key)
      values (tg_table_name, new.id, uid, k)
      on conflict (table_name, record_id, user_id) do update set name_key = excluded.name_key;
      changed := true;
    end if;
  end loop;

  if tg_op = 'UPDATE' and changed and auth.uid() is not null and old.created_by is distinct from auth.uid() then
    raise exception 'Only the person who created this can assign it to someone else.' using errcode = '42501';
  end if;
  return null;
end;
$$;

-- A new name is written into the records already shared with that user.
create or replace function public.rename_in_shared_records()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_key text := public.person_key(old.full_name);
  new_key text := public.person_key(new.full_name);
  t text;
begin
  if old_key is null or new_key is null or new.full_name = old.full_name then return null; end if;

  update public.record_access set name_key = new_key where user_id = new.id and name_key = old_key;

  foreach t in array array['tasks', 'follow_ups', 'daily_tasks', 'reminders', 'work_schedules', 'chat_conversations'] loop
    continue when to_regclass('public.' || t) is null;
    execute format(
      'update public.%I r set %s where r.id in (select a.record_id from public.record_access a
         where a.table_name = %L and a.user_id = $1 and a.name_key = $4)
         and $3 = any (public.record_people(%L, to_jsonb(r)))',
      t,
      case t
        when 'tasks' then 'assigned_to = $2'
        when 'follow_ups' then 'owner = $2'
        when 'work_schedules' then 'extra = jsonb_set(r.extra, ''{member}'', to_jsonb($2))'
        when 'daily_tasks' then 'extra = r.extra || jsonb_strip_nulls(jsonb_build_object(
            ''assignee'', case when public.person_key(r.extra ->> ''assignee'') = $3 then to_jsonb($2) end,
            ''owner'', case when public.person_key(r.extra ->> ''owner'') = $3 then to_jsonb($2) end))'
        when 'chat_conversations' then 'extra = jsonb_set(r.extra, ''{members}'', (
            select jsonb_agg(case when public.person_key(m.v) = $3 then to_jsonb($2) else to_jsonb(m.v) end order by m.n)
            from jsonb_array_elements_text(r.extra -> ''members'') with ordinality m(v, n)))'
        else 'extra = jsonb_set(r.extra, ''{assignee}'', to_jsonb($2))'
      end, t, t)
    using new.id, new.full_name, old_key, new_key;
  end loop;

  if to_regclass('public.chat_messages') is not null then
    update public.chat_messages m set extra = jsonb_set(m.extra, '{from}', to_jsonb(new.full_name))
     where m.created_by = new.id and public.person_key(m.extra ->> 'from') = old_key;
  end if;
  return null;
end;
$$;

drop trigger if exists profiles_rename_shared on public.profiles;
create trigger profiles_rename_shared after update of full_name on public.profiles
  for each row execute function public.rename_in_shared_records();

revoke execute on function public.user_for_name(text) from public, anon, authenticated;
revoke execute on function public.record_people(text, jsonb) from public, anon, authenticated;
revoke execute on function public.person_key(text) from public, anon, authenticated;
revoke execute on function public.guard_unique_name() from public, anon, authenticated;
revoke execute on function public.sync_record_access() from public, anon, authenticated;
revoke execute on function public.rename_in_shared_records() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Existing records, and access rules by user id
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['tasks', 'follow_ups', 'daily_tasks', 'reminders', 'work_schedules', 'chat_conversations'] loop
    continue when to_regclass('public.' || t) is null;

    -- Existing records are linked once, the first time this runs for a table.
    if not exists (select 1 from pg_trigger
                   where tgrelid = to_regclass('public.' || t) and tgname = t || '_sync_access') then
      execute format('insert into public.record_access (table_name, record_id, user_id, name_key)
                      select %L, x.id, x.uid, x.k
                      from (select r.id, k, public.user_for_name(k) as uid
                            from public.%I r cross join lateral unnest(public.record_people(%L, to_jsonb(r))) k) x
                      where x.uid is not null
                      on conflict do nothing', t, t, t);
      execute format('create trigger %I after insert or update or delete on public.%I
                      for each row execute function public.sync_record_access()', t || '_sync_access', t);
    end if;

    -- the earlier rules, which matched by name
    execute format('drop policy if exists "%s_select_own_or_assigned" on public.%I', t, t);
    execute format('drop policy if exists "%s_update_own_or_assigned" on public.%I', t, t);
    execute format('drop policy if exists "%s_select_own_or_member" on public.%I', t, t);
    execute format('drop policy if exists "%s_select_members" on public.%I', t, t);
    execute format('drop policy if exists "%s_insert_member" on public.%I', t, t);

    execute format('drop policy if exists "%s_select_shared" on public.%I', t, t);
    execute format('create policy "%s_select_shared" on public.%I
                    for select to authenticated
                    using (public.app_role() is not null
                           and (created_by = auth.uid() or id in (select public.shared_record_ids(%L))))', t, t, t);

    if t in ('tasks', 'follow_ups', 'daily_tasks', 'reminders') then
      execute format('drop policy if exists "%s_update_shared" on public.%I', t, t);
      execute format('create policy "%s_update_shared" on public.%I
                      for update to authenticated
                      using (public.app_role() is not null
                             and (created_by = auth.uid() or id in (select public.shared_record_ids(%L))))
                      with check (created_by = auth.uid() or id in (select public.shared_record_ids(%L)))', t, t, t, t);
    end if;
  end loop;

  if to_regclass('public.chat_conversations') is not null then
    drop policy if exists "chat_conversations_insert_own" on public.chat_conversations;
    create policy "chat_conversations_insert_own" on public.chat_conversations
      for insert to authenticated
      with check (public.app_role() is not null and created_by = auth.uid());
  end if;
end;
$$;

-- Nothing may match people by name any more. (If this fails, a rule still does.)
drop function if exists public.is_chat_member(jsonb);
drop function if exists public.app_user_name();

notify pgrst, 'reload schema';

commit;

-- To list who can open what:
-- select a.table_name, p.full_name, count(*) from public.record_access a join public.profiles p on p.id = a.user_id group by 1, 2 order by 1, 2;
