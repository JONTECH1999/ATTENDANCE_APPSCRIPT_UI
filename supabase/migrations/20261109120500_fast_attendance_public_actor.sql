create or replace function public.save_fast_attendance(
  p_event_id text,
  p_schedule_id text,
  p_event_date date,
  p_entries jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  saved_count integer := 0;
  cleared_count integer := 0;
  entry jsonb;
  member_row public.members%rowtype;
  event_row public.events%rowtype;
  schedule_row public.event_schedules%rowtype;
  actor_email text := coalesce(
    (select email from public.profiles where id = (select auth.uid())),
    'Public visitor'
  );
begin
  if not public.has_app_role(array['secretary', 'admin']) then
    raise exception 'Editing access is required to save attendance.';
  end if;
  if jsonb_typeof(p_entries) <> 'array' then
    raise exception 'Attendance entries must be provided as a list.';
  end if;
  select * into event_row from public.events where event_id = p_event_id;
  if not found then raise exception 'The selected event was not found.'; end if;
  select * into schedule_row from public.event_schedules
    where schedule_id = p_schedule_id and event_id = p_event_id;
  if not found then raise exception 'The selected schedule does not belong to this event.'; end if;

  for entry in select value from jsonb_array_elements(p_entries)
  loop
    if entry ->> 'status' not in ('Present', 'Absent') then
      raise exception 'An attendance entry has an invalid status.';
    end if;
    select * into member_row from public.members where member_id = entry ->> 'memberId';
    if not found then raise exception 'An attendance entry references an unknown member.'; end if;
  end loop;

  for entry in select value from jsonb_array_elements(p_entries)
  loop
    select * into member_row from public.members where member_id = entry ->> 'memberId';
    if entry ->> 'status' = 'Absent' then
      delete from public.attendance_records
        where member_id = member_row.member_id and event_id = p_event_id
          and schedule_id = p_schedule_id and event_date = p_event_date;
      cleared_count := cleared_count + 1;
    else
      insert into public.attendance_records (
        event_id, schedule_id, member_id, member_name, event_name, event_date,
        schedule, status, recorded_by, recorded_at, updated_at
      ) values (
        p_event_id, p_schedule_id, member_row.member_id,
        coalesce(nullif(member_row.full_name, ''), concat_ws(' ', member_row.first_name, member_row.middle_name, member_row.last_name)),
        event_row.name, p_event_date, schedule_row.name, 'Present',
        actor_email, now(), now()
      )
      on conflict (member_id, event_id, schedule_id, event_date)
      do update set status = excluded.status, updated_at = now(),
        recorded_by = excluded.recorded_by;
      saved_count := saved_count + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'message',
    format('%s Present mark%s saved; %s mark%s cleared.',
      saved_count, case when saved_count = 1 then '' else 's' end,
      cleared_count, case when cleared_count = 1 then '' else 's' end)
  );
end;
$$;

grant execute on function public.save_fast_attendance(text, text, date, jsonb) to service_role;
