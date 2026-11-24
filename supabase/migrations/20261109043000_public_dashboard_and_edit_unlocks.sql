create or replace function public.get_public_dashboard_summary(
  p_start_date date default null,
  p_end_date date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_end date := coalesce(p_end_date, (now() at time zone 'Asia/Manila')::date);
  v_start date := coalesce(
    p_start_date,
    date_trunc('month', ((now() at time zone 'Asia/Manila')::date - interval '11 months'))::date
  );
  v_total_members bigint;
  v_active_members bigint;
  v_total_events bigint;
  v_attendance_count bigint;
begin
  if v_start > v_end then
    raise exception 'The date range is invalid. Check the From and To dates.';
  end if;

  select
    count(*),
    count(*) filter (
      where lower(trim(membership_status)) in (
        'active',
        'active locale',
        'active zoom',
        'active other locale',
        'active (locale)',
        'active (zoom)',
        'active (other locale)'
      )
    )
  into v_total_members, v_active_members
  from public.members
  where date_registered is null or date_registered <= v_end;

  select
    count(distinct (event_id, schedule_id, event_date)),
    count(distinct (member_id, event_id, schedule_id, event_date))
      filter (where lower(trim(status)) in ('present', 'attended', 'on time'))
  into v_total_events, v_attendance_count
  from public.attendance_records
  where event_date between v_start and v_end;

  return jsonb_build_object(
    'period', jsonb_build_object('startDate', v_start, 'endDate', v_end),
    'summary', jsonb_build_object(
      'totalMembers', v_total_members,
      'activeMembers', v_active_members,
      'totalEvents', v_total_events,
      'attendanceCount', v_attendance_count,
      'averageAttendancePercent', null,
      'newMembers', null,
      'newMembersThisMonth', null,
      'atRiskMembers', null
    ),
    'membershipStatuses', '[]'::jsonb,
    'categories', '[]'::jsonb,
    'activityStatuses', '[]'::jsonb,
    'attendanceTrend', '[]'::jsonb,
    'breakdowns', '[]'::jsonb,
    'statisticsRows', '[]'::jsonb,
    'members', '[]'::jsonb
  );
end;
$$;

revoke all on function public.get_public_dashboard_summary(date, date) from public;
grant execute on function public.get_public_dashboard_summary(date, date) to anon, authenticated;

create table if not exists public.attendance_role_unlocks (
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('secretary', 'operations', 'auditor', 'admin')),
  expires_at timestamptz not null,
  primary key (user_id, role)
);

alter table public.attendance_role_unlocks enable row level security;
revoke all on table public.attendance_role_unlocks from public, anon, authenticated;
grant all on table public.attendance_role_unlocks to service_role;
