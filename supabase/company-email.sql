-- ============================================================================
-- Meridian CRM — each user's company mailbox (Microsoft 365, approved once)
--
-- Run AFTER roles.sql and users-update.sql: Supabase dashboard → SQL Editor →
-- New query → paste → Run. Safe to re-run. Adds one empty column: no existing
-- data, role or access rule changes.
--
-- With the company's Microsoft 365 approval the CRM can send as any company
-- mailbox, so this address decides who a person sends as. Only an Admin or CEO
-- may set it; the database refuses anyone else, however they try.
-- ============================================================================

alter table public.profiles add column if not exists company_email text not null default '';

alter table public.profiles drop constraint if exists profiles_company_email_format;
alter table public.profiles add constraint profiles_company_email_format
  check (company_email = '' or (company_email = lower(company_email) and length(company_email) <= 320
         and company_email ~ '^[^[:space:]@/?#]+@[^[:space:]@/?#]+\.[^[:space:]@/?#]+$'));

-- One mailbox per person: nobody sends from a colleague's address by mistake.
create unique index if not exists profiles_company_email_unique
  on public.profiles (company_email) where company_email <> '';

create or replace function public.guard_company_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and coalesce(public.app_role(), '') not in ('Admin', 'CEO') then
    raise exception 'Only an Admin or CEO can set a company email.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_company_email() from public, anon, authenticated;

drop trigger if exists profiles_guard_company_email on public.profiles;
create trigger profiles_guard_company_email
  before update on public.profiles
  for each row when (new.company_email is distinct from old.company_email)
  execute function public.guard_company_email();

drop trigger if exists profiles_guard_company_email_insert on public.profiles;
create trigger profiles_guard_company_email_insert
  before insert on public.profiles
  for each row when (new.company_email <> '')
  execute function public.guard_company_email();

notify pgrst, 'reload schema';

-- Check the result:
-- select full_name, email, company_email from public.profiles order by created_at;
