create table if not exists public.attendance_public_role_unlocks (
  token_hash text primary key,
  role text not null check (role in ('secretary', 'operations', 'auditor', 'admin')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.attendance_public_role_unlocks enable row level security;
revoke all on table public.attendance_public_role_unlocks from public, anon, authenticated;
grant all on table public.attendance_public_role_unlocks to service_role;
grant execute on function public.get_public_dashboard_summary(date, date) to service_role;
grant execute on function public.move_member_to_trash(text) to service_role;
grant execute on function public.restore_deleted_member(text) to service_role;
grant execute on function public.save_fast_attendance(text, text, date, jsonb) to service_role;
grant execute on function public.save_auditing_collections(text, jsonb) to service_role;

create or replace function public.has_app_role(allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select auth.role()) = 'service_role'
    or public.current_app_role() = any(allowed_roles),
    false
  )
$$;
