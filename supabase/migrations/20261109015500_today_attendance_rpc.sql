create or replace function public.get_today_attendance_summary()
returns jsonb
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
declare
  attendance_date date := (now() at time zone 'Asia/Manila')::date;
  result jsonb;
begin
  if not coalesce(
    public.has_app_role(array['secretary', 'operations', 'auditor', 'admin']),
    false
  ) then
    raise exception 'Your account does not have permission for this action.'
      using errcode = '42501';
  end if;

  with active_members as (
    select
      member_id,
      coalesce(
        nullif(btrim(full_name), ''),
        concat_ws(' ',
          nullif(btrim(first_name), ''),
          nullif(btrim(middle_name), ''),
          nullif(btrim(last_name), '')
        ),
        'Name not recorded'
      ) as name
    from public.members
    where membership_status ~* '^active([[:space:]]|$)'
       or membership_status ~* '^suspended[[:space:]]*\(active\)$'
  ),
  present_members as (
    select
      member_id,
      coalesce(
        max(nullif(btrim(member_name), '')),
        (select active.name from active_members active where active.member_id = attendance.member_id),
        'Name not recorded'
      ) as name,
      string_agg(distinct nullif(btrim(schedule), ''), ', ' order by nullif(btrim(schedule), '')) as schedule
    from public.attendance_records attendance
    where event_date = attendance_date
      and status ~* '^(present|attended|on time)$'
    group by member_id
  ),
  attendees as (
    select member_id, name, 'Present'::text as status, coalesce(schedule, '') as schedule
    from present_members
    union all
    select active.member_id, active.name, 'Absent'::text, ''::text
    from active_members active
    where not exists (
      select 1 from present_members present where present.member_id = active.member_id
    )
  )
  select jsonb_build_object(
    'date', attendance_date::text,
    'eventName', 'Today''s attendance',
    'activeMembers', (select count(*) from active_members),
    'present', (select count(*) from present_members),
    'absent', greatest(
      0,
      (select count(*) from active_members) - (select count(*) from present_members)
    ),
    'attendees', coalesce(
      (select jsonb_agg(
        jsonb_build_object(
          'memberId', member_id,
          'name', name,
          'status', status,
          'schedule', schedule
        )
        order by name
      ) from attendees),
      '[]'::jsonb
    )
  )
  into result;

  return result;
end;
$$;

revoke all on function public.get_today_attendance_summary() from public, anon;
grant execute on function public.get_today_attendance_summary() to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1
       from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'attendance_records'
     ) then
    alter publication supabase_realtime add table public.attendance_records;
  end if;
end;
$$;
