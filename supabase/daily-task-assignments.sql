-- ============================================================================
-- Meridian CRM — Daily Tasks assigned by managers
--
-- Run AFTER share-with-assignee.sql (and again if you re-run that one):
-- Supabase dashboard → SQL Editor → New query → paste → Run. Safe to re-run.
-- Nothing is deleted: existing daily tasks are kept as they are.
--
--   | Action                                   | Who                                       |
--   |------------------------------------------|-------------------------------------------|
--   | Assign a task to someone else            | Admin, CEO and Manager only               |
--   | See and update a task                    | its creator, its assignee and its owner   |
--   | Move it (To Do / In Progress / Done),    | only its assignee (a task with no         |
--   |  tick its checklist, change its progress |  assignee user: whoever may edit it)      |
--   | Edit its title, checklist, date, owner   | its creator and owner (not its status)    |
--   | Reassign it                              | only its creator (share-with-assignee)    |
--   | Delete it                                | only its creator, Admin / CEO / Manager   |
--
-- Owners are matched to users by name, like assignees (see share-with-assignee.sql).
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. A daily task is shared with its owner as well as its assignee.
--    (Same definitions as share-with-assignee.sql, which now includes the owner.)
-- ---------------------------------------------------------------------------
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

revoke execute on function public.record_people(text, jsonb) from public, anon, authenticated;
revoke execute on function public.rename_in_shared_records() from public, anon, authenticated;

-- Existing daily tasks: give their owners access.
insert into public.record_access (table_name, record_id, user_id, name_key)
select 'daily_tasks', x.id, x.uid, x.k
from (select r.id, k, public.user_for_name(k) as uid
      from public.daily_tasks r cross join lateral unnest(public.record_people('daily_tasks', to_jsonb(r))) k) x
where x.uid is not null
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 2. Who may assign and who may move a task
-- ---------------------------------------------------------------------------
-- True when a checklist item was ticked or unticked (items are matched by id).
create or replace function public.checklist_ticks_changed(a jsonb, b jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select exists (
    select 1
    from jsonb_array_elements(case when jsonb_typeof(a) = 'array' then a else '[]'::jsonb end) n
    left join jsonb_array_elements(case when jsonb_typeof(b) = 'array' then b else '[]'::jsonb end) o
      on o ->> 'id' = n ->> 'id'
    where coalesce(n -> 'done' = 'true'::jsonb, false) is distinct from coalesce(o -> 'done' = 'true'::jsonb, false)
  )
$$;

create or replace function public.check_daily_task()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  my_key text;
  new_assignee text := public.person_key(new.extra ->> 'assignee');
  assignee_id uuid;
begin
  if me is null then return new; end if; -- the SQL editor and service jobs

  -- Only Admin, CEO and Manager give a task to someone else.
  select public.person_key(p.full_name) into my_key from public.profiles p where p.id = me;
  if coalesce(public.app_role(), '') not in ('Admin', 'CEO', 'Manager')
     and new_assignee is not null and new_assignee is distinct from my_key
     and (tg_op = 'INSERT' or new_assignee is distinct from public.person_key(old.extra ->> 'assignee')) then
    raise exception 'Only managers, admins and the CEO can assign tasks to someone.' using errcode = '42501';
  end if;

  -- Only the assignee moves the task or ticks its checklist.
  if tg_op = 'UPDATE' then
    assignee_id := public.user_for_name(public.person_key(old.extra ->> 'assignee'));
    if assignee_id is not null and assignee_id <> me
       and (new.extra -> 'status' is distinct from old.extra -> 'status'
            or new.extra -> 'progress' is distinct from old.extra -> 'progress'
            or public.checklist_ticks_changed(new.extra -> 'checklist', old.extra -> 'checklist')) then
      raise exception 'Only the person this task is assigned to can move it or tick its checklist.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.check_daily_task() from public, anon, authenticated;
revoke execute on function public.checklist_ticks_changed(jsonb, jsonb) from public, anon;

drop trigger if exists daily_tasks_check on public.daily_tasks;
create trigger daily_tasks_check before insert or update on public.daily_tasks
  for each row execute function public.check_daily_task();

notify pgrst, 'reload schema';

commit;
