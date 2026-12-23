-- ============================================================================
-- Meridian CRM — Admin, CEO and Manager see everyone's check-ins
--
-- Run AFTER team-pages.sql: Supabase dashboard → SQL Editor → New query →
-- paste → Run. Safe to re-run. (team-pages.sql now includes this too.)
--
-- Before this, each user could read only their own check-ins, so on the
-- Check-in & Check-out page an Admin, CEO or Manager saw everyone else as
-- "not checked in".
--
--   | Action                     | Who                                              |
--   |----------------------------|--------------------------------------------------|
--   | See a check-in             | the user who made it, and Admin, CEO or Manager  |
--   | Check in, out, take breaks | only for yourself                                |
--   | Delete a check-in          | only its creator, and only Admin, CEO or Manager |
-- ============================================================================

drop policy if exists "attendance_select_own" on public.attendance;
drop policy if exists "attendance_select_own_or_managers" on public.attendance;
create policy "attendance_select_own_or_managers" on public.attendance
  for select to authenticated
  using (public.app_role() is not null
         and (created_by = auth.uid() or public.app_role() in ('Admin', 'CEO', 'Manager')));

notify pgrst, 'reload schema';
