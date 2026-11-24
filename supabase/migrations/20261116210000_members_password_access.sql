alter table public.attendance_public_role_unlocks
  drop constraint if exists attendance_public_role_unlocks_role_check;

alter table public.attendance_public_role_unlocks
  add constraint attendance_public_role_unlocks_role_check
  check (role in ('secretary', 'members', 'operations', 'auditor', 'admin'));
