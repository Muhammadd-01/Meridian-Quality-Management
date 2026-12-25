-- ============================================================================
-- Meridian CRM — Employee Targets (target vs achieved)
--
-- Run AFTER record-ownership.sql and share-with-assignee.sql:
-- Supabase dashboard → SQL Editor → New query → paste → Run. Safe to re-run.
-- Adds one table and one function; changes no existing table, rule or record.
--
-- Targets: one record per employee per month. Every field is kept in the
-- extra column: employeeId (the user's id), employeeName, month (YYYY-MM),
-- revenue, dealsWon, newDeals, followUps.
--
--   | Action                         | Who                                          |
--   |--------------------------------|----------------------------------------------|
--   | Set, change or remove a target | Admin, CEO or Manager                        |
--   | See a target                   | Admin, CEO or Manager, and the employee      |
--   |                                | it is for                                    |
--
-- Achieved figures: public.employee_target_progress(from, to) returns TOTALS
-- only (no records, names of clients or deal details) for each user:
--   revenue    value of deals moved to Closed Won in the period (by their creator)
--   deals_won  number of those deals
--   new_deals  deals created in the period
--   follow_ups follow-ups marked Done (credited to the person they are assigned
--              to) plus activities marked Completed, dated in the period
-- Admin, CEO and Manager get every active user; everyone else gets only their
-- own row. Record access is unchanged: nobody can open a record they could
-- not open before.
-- ============================================================================

begin;

create table if not exists public.employee_targets (
  id          text primary key default gen_random_uuid()::text,
  extra       jsonb not null default '{}'::jsonb,
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists employee_targets_created_by_idx on public.employee_targets (created_by);
create index if not exists employee_targets_created_at_idx on public.employee_targets (created_at desc);
create index if not exists employee_targets_employee_idx on public.employee_targets ((extra ->> 'employeeId'), (extra ->> 'month'));

-- One target per employee per month.
create unique index if not exists employee_targets_one_per_month
  on public.employee_targets ((extra ->> 'employeeId'), (extra ->> 'month'))
  where extra ? 'employeeId' and extra ? 'month';

-- A target must name a user and a month, and hold no negative numbers.
create or replace function public.check_employee_target()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  k text;
begin
  if coalesce(new.extra ->> 'employeeId', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Choose the employee this target is for.' using errcode = '23514';
  end if;
  if coalesce(new.extra ->> 'month', '') !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Choose the month this target is for.' using errcode = '23514';
  end if;
  foreach k in array array['revenue', 'dealsWon', 'newDeals', 'followUps'] loop
    if new.extra ? k and jsonb_typeof(new.extra -> k) not in ('number', 'null') then
      raise exception 'Targets must be numbers.' using errcode = '23514';
    end if;
    if jsonb_typeof(new.extra -> k) = 'number' and (new.extra ->> k)::numeric < 0 then
      raise exception 'Targets cannot be negative.' using errcode = '23514';
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists employee_targets_check on public.employee_targets;
create trigger employee_targets_check before insert or update on public.employee_targets
  for each row execute function public.check_employee_target();

-- set_updated_at is from schema.sql, set_record_owner from record-ownership.sql
drop trigger if exists employee_targets_set_updated_at on public.employee_targets;
create trigger employee_targets_set_updated_at before update on public.employee_targets
  for each row execute function public.set_updated_at();
drop trigger if exists employee_targets_set_owner on public.employee_targets;
create trigger employee_targets_set_owner before insert or update on public.employee_targets
  for each row execute function public.set_record_owner();

alter table public.employee_targets enable row level security;
revoke all on public.employee_targets from anon;
grant select, insert, update, delete on public.employee_targets to authenticated;

drop policy if exists "employee_targets_select" on public.employee_targets;
drop policy if exists "employee_targets_insert_managers" on public.employee_targets;
drop policy if exists "employee_targets_update_managers" on public.employee_targets;
drop policy if exists "employee_targets_delete_managers" on public.employee_targets;

create policy "employee_targets_select" on public.employee_targets
  for select to authenticated
  using (public.app_role() in ('Admin', 'CEO', 'Manager')
         or (public.app_role() is not null and extra ->> 'employeeId' = auth.uid()::text));

create policy "employee_targets_insert_managers" on public.employee_targets
  for insert to authenticated
  with check (public.app_role() in ('Admin', 'CEO', 'Manager') and created_by = auth.uid());

create policy "employee_targets_update_managers" on public.employee_targets
  for update to authenticated
  using (public.app_role() in ('Admin', 'CEO', 'Manager'))
  with check (public.app_role() in ('Admin', 'CEO', 'Manager'));

create policy "employee_targets_delete_managers" on public.employee_targets
  for delete to authenticated
  using (public.app_role() in ('Admin', 'CEO', 'Manager'));

-- ---------------------------------------------------------------------------
-- Achieved figures per user, totals only.
-- ---------------------------------------------------------------------------
drop function if exists public.employee_target_progress(date, date);
create function public.employee_target_progress(p_from date, p_to date)
returns table (user_id uuid, full_name text, app_role text, is_active boolean,
               revenue numeric, deals_won integer, new_deals integer, follow_ups integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me_role text := public.app_role();
begin
  if me_role is null then
    raise exception 'Your account is not active.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a period of at most a year.' using errcode = '22023';
  end if;

  return query
  with people as (
    select p.id, p.full_name, p.app_role, p.is_active from public.profiles p
    where case when me_role in ('Admin', 'CEO', 'Manager')
               then p.is_active or p.id = auth.uid()
                    or exists (select 1 from public.employee_targets t where t.extra ->> 'employeeId' = p.id::text)
               else p.id = auth.uid() end
  ),
  won as (
    select d.created_by as uid, sum(d.value) as revenue, count(*)::int as n
    from public.deals d
    where d.stage = 'Closed Won'
      and coalesce(d.closed_at, d.expected_close, d.created_at::date) between p_from and p_to
    group by d.created_by
  ),
  created as (
    select d.created_by as uid, count(*)::int as n
    from public.deals d
    where d.created_at::date between p_from and p_to
    group by d.created_by
  ),
  done as (
    select coalesce((select a.user_id from public.record_access a
                     where a.table_name = 'follow_ups' and a.record_id = f.id limit 1), f.created_by) as uid
    from public.follow_ups f
    where f.status = 'Done'
      and (f.extra ->> 'due') ~ '^\d{4}-\d{2}-\d{2}'
      and left(f.extra ->> 'due', 10)::date between p_from and p_to
    union all
    select x.created_by
    from public.activities x
    where x.extra ->> 'status' = 'Completed'
      and (x.extra ->> 'dateTime') ~ '^\d{4}-\d{2}-\d{2}'
      and left(x.extra ->> 'dateTime', 10)::date between p_from and p_to
  ),
  done_by as (select uid, count(*)::int as n from done group by uid)
  select pe.id, pe.full_name, pe.app_role, pe.is_active,
         coalesce(w.revenue, 0), coalesce(w.n, 0), coalesce(c.n, 0), coalesce(db.n, 0)
  from people pe
  left join won w on w.uid = pe.id
  left join created c on c.uid = pe.id
  left join done_by db on db.uid = pe.id
  order by pe.full_name;
end;
$$;

revoke execute on function public.employee_target_progress(date, date) from public, anon;
grant execute on function public.employee_target_progress(date, date) to authenticated;
revoke execute on function public.check_employee_target() from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;
