-- ============================================================================
-- Meridian CRM — every user sees the whole Team page
--
-- Run AFTER team-pages.sql:
-- Supabase dashboard → SQL Editor → New query → paste → Run. Safe to re-run.
-- Adds one read rule; changes no data and no other rule.
--
--   | Action                    | Who                                              |
--   |---------------------------|--------------------------------------------------|
--   | See team records          | every active user (all roles, Employees too)     |
--   | Add a team record         | any active user, as its creator (unchanged)      |
--   | Edit a team record        | only its creator (unchanged)                     |
--   | Delete a team record      | only its creator, Admin / CEO / Manager (unch.)  |
--
-- Rules for the same action are combined with OR, so this adds to
-- "team_members_select_own" from team-pages.sql without replacing it.
-- ============================================================================

begin;

drop policy if exists "team_members_select_all" on public.team_members;
create policy "team_members_select_all" on public.team_members
  for select to authenticated
  using (public.app_role() is not null);

notify pgrst, 'reload schema';

commit;
