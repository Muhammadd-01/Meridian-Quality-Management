-- ============================================================================
-- Meridian CRM — tables for Leaves, Daily Reports, Calendar and Chat
--
-- Run AFTER record-ownership.sql and share-with-assignee.sql:
-- Supabase dashboard → SQL Editor → New query → paste → Run. Safe to re-run.
--
-- Every field is kept in the extra column. Who can do what:
--
--   Leave requests, daily reports
--     * see:    the user who created it, and Admin, CEO or Manager
--     * edit:   its creator; Admin, CEO or Manager can also approve or
--               reject a leave request (only they can approve or reject)
--   Calendar events
--     * see and edit: only the user who created it
--   Chat
--     * a conversation and its messages: only its members (matched by full
--       name in extra->'members', like Tasks) and the user who started it
--     * a message can be sent only into a conversation you are in, and
--       edited (deleted for everyone) only by its sender
--   Deleting any record: only its creator, and only Admin, CEO or Manager.
-- ============================================================================

do $$
declare
  t text;
begin
  foreach t in array array['leave_requests', 'daily_reports', 'calendar_events', 'chat_conversations', 'chat_messages'] loop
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
-- Leave requests and daily reports: managers see everyone's
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['leave_requests', 'daily_reports'] loop
    execute format('drop policy if exists "%s_select_own" on public.%I', t, t);
    execute format('drop policy if exists "%s_select_own_or_managers" on public.%I', t, t);
    execute format('create policy "%s_select_own_or_managers" on public.%I
                    for select to authenticated
                    using (public.app_role() is not null
                           and (created_by = auth.uid() or public.app_role() in (''Admin'', ''CEO'', ''Manager'')))', t, t);
  end loop;
end;
$$;

-- Managers approve or reject anyone's leave request.
drop policy if exists "leave_requests_update_own" on public.leave_requests;
drop policy if exists "leave_requests_update_own_or_managers" on public.leave_requests;
create policy "leave_requests_update_own_or_managers" on public.leave_requests
  for update to authenticated
  using (public.app_role() is not null
         and (created_by = auth.uid() or public.app_role() in ('Admin', 'CEO', 'Manager')))
  with check (public.app_role() is not null
              and (created_by = auth.uid() or public.app_role() in ('Admin', 'CEO', 'Manager')));

-- Only Admin, CEO or Manager may approve or reject (an employee cannot approve their own leave).
create or replace function public.guard_leave_decision()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_status text := coalesce(new.extra->>'status', '');
  old_status text := case when tg_op = 'UPDATE' then coalesce(old.extra->>'status', '') else '' end;
begin
  if new_status in ('Approved', 'Rejected') and new_status is distinct from old_status
     and coalesce(public.app_role(), '') not in ('Admin', 'CEO', 'Manager') then
    raise exception 'Only an Admin, CEO or Manager can approve or reject leave.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists leave_requests_guard_decision on public.leave_requests;
create trigger leave_requests_guard_decision before insert or update on public.leave_requests
  for each row execute function public.guard_leave_decision();

-- ---------------------------------------------------------------------------
-- Chat: members only
-- ---------------------------------------------------------------------------
create or replace function public.is_chat_member(members jsonb)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from jsonb_array_elements_text(coalesce(members, '[]'::jsonb)) m
    where lower(trim(m)) = public.app_user_name()
  )
$$;

revoke execute on function public.is_chat_member(jsonb) from public, anon;
grant execute on function public.is_chat_member(jsonb) to authenticated;

drop policy if exists "chat_conversations_select_own" on public.chat_conversations;
drop policy if exists "chat_conversations_insert_own" on public.chat_conversations;
drop policy if exists "chat_conversations_select_members" on public.chat_conversations;
drop policy if exists "chat_conversations_insert_member" on public.chat_conversations;

create policy "chat_conversations_select_members" on public.chat_conversations
  for select to authenticated
  using (public.app_role() is not null
         and (created_by = auth.uid() or public.is_chat_member(extra->'members')));

-- You can only start a conversation you are a member of.
create policy "chat_conversations_insert_member" on public.chat_conversations
  for insert to authenticated
  with check (public.app_role() is not null and created_by = auth.uid()
              and public.is_chat_member(extra->'members'));

drop policy if exists "chat_messages_select_own" on public.chat_messages;
drop policy if exists "chat_messages_insert_own" on public.chat_messages;
drop policy if exists "chat_messages_select_members" on public.chat_messages;
drop policy if exists "chat_messages_insert_member" on public.chat_messages;

-- A message is visible to whoever can see its conversation.
create policy "chat_messages_select_members" on public.chat_messages
  for select to authenticated
  using (public.app_role() is not null
         and exists (select 1 from public.chat_conversations c
                     where c.id = chat_messages.extra->>'conversationId'));

-- You can only post into a conversation you can see.
create policy "chat_messages_insert_member" on public.chat_messages
  for insert to authenticated
  with check (public.app_role() is not null and created_by = auth.uid()
              and exists (select 1 from public.chat_conversations c
                          where c.id = chat_messages.extra->>'conversationId'));

-- People you can message: active CRM users, name and title only.
create or replace function public.chat_directory()
returns table (id uuid, full_name text, job_title text, app_role text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.full_name, coalesce(p.job_title, ''), p.app_role
  from public.profiles p
  where public.app_role() is not null
    and p.is_active
    and coalesce(trim(p.full_name), '') <> ''
  order by p.full_name
$$;

revoke execute on function public.chat_directory() from public, anon;
grant execute on function public.chat_directory() to authenticated;

notify pgrst, 'reload schema';
