create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text,
  role text not null default 'pending'
    check (role in ('pending', 'secretary', 'operations', 'auditor', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.current_app_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = (select auth.uid())
$$;

create or replace function public.has_app_role(allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_app_role() = any(allowed_roles), false)
$$;

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    coalesce(new.email, ''),
    nullif(new.raw_user_meta_data ->> 'display_name', '')
  )
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.create_profile_for_new_user();

create table if not exists public.members (
  member_id text primary key,
  number integer,
  full_name text not null default '',
  first_name text not null default '',
  middle_name text not null default '',
  last_name text not null default '',
  contact_number text not null default '',
  email text not null default '',
  age integer,
  gender text not null default '',
  membership_status text not null default 'Active (Locale)',
  category text not null default 'Junior',
  student_status text not null default '',
  employment_status text not null default '',
  registered_voter text not null default '',
  working_student text not null default '',
  out_of_school_youth text not null default '',
  parent_baptism_status text not null default '',
  committees text not null default '',
  multiple_committee text not null default '',
  baptismal_date date,
  years_in_church integer,
  socio_economic_status text not null default '',
  condition text not null default '',
  former_knc text not null default '',
  birthday date,
  address text not null default '',
  fb_online_community text not null default '',
  mcgi_tv text not null default '',
  sabbath_date date,
  date_registered date,
  last_attendance_date date,
  attendance_count integer,
  attendance_percentage numeric(8,5),
  activity_status text not null default '',
  activity_reason text not null default '',
  notes text not null default '',
  account_remarks text not null default '',
  extra jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.events (
  event_id text primary key,
  name text not null,
  category text not null default '',
  start_date date,
  end_date date,
  location text not null default '',
  description text not null default '',
  program text not null default '',
  status text not null default 'Ongoing',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.event_schedules (
  schedule_id text primary key,
  event_id text not null references public.events(event_id) on update cascade on delete cascade,
  name text not null default 'Schedule',
  event_date date,
  day_of_week text not null default '',
  start_time text not null default '',
  end_time text not null default '',
  location text not null default '',
  notes text not null default '',
  mpro_incharge text not null default '',
  officers_assigned text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.attendance_records (
  attendance_id uuid primary key default gen_random_uuid(),
  event_id text not null references public.events(event_id) on update cascade on delete restrict,
  schedule_id text not null references public.event_schedules(schedule_id) on update cascade on delete restrict,
  member_id text not null,
  member_name text not null default '',
  event_name text not null default '',
  event_date date not null,
  schedule text not null default '',
  status text not null default 'Present',
  recorded_by text not null default '',
  recorded_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  notes text not null default '',
  unique (member_id, event_id, schedule_id, event_date)
);

create table if not exists public.deleted_members (
  member_id text primary key,
  member_data jsonb not null,
  deleted_at timestamptz not null default now(),
  deleted_by text not null default ''
);

create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete set null,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists attendance_records_date_idx
  on public.attendance_records (event_date, event_id, schedule_id);
create index if not exists attendance_records_member_idx
  on public.attendance_records (member_id, event_date desc);
create index if not exists event_schedules_event_idx
  on public.event_schedules (event_id, event_date);

alter table public.profiles enable row level security;
alter table public.members enable row level security;
alter table public.events enable row level security;
alter table public.event_schedules enable row level security;
alter table public.attendance_records enable row level security;
alter table public.deleted_members enable row level security;
alter table public.audit_log enable row level security;

drop policy if exists "profiles read own or admin" on public.profiles;
create policy "profiles read own or admin" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.has_app_role(array['admin']));
drop policy if exists "profiles admin updates" on public.profiles;
create policy "profiles admin updates" on public.profiles
  for update to authenticated
  using (public.has_app_role(array['admin']))
  with check (public.has_app_role(array['admin']));

drop policy if exists "members read assigned users" on public.members;
create policy "members read assigned users" on public.members
  for select to authenticated
  using (public.has_app_role(array['secretary', 'operations', 'auditor', 'admin']));
drop policy if exists "members write secretary" on public.members;
create policy "members write secretary" on public.members
  for all to authenticated
  using (public.has_app_role(array['secretary', 'admin']))
  with check (public.has_app_role(array['secretary', 'admin']));

drop policy if exists "events read assigned users" on public.events;
create policy "events read assigned users" on public.events
  for select to authenticated
  using (public.has_app_role(array['secretary', 'operations', 'auditor', 'admin']));
drop policy if exists "events write secretary" on public.events;
create policy "events write secretary" on public.events
  for all to authenticated
  using (public.has_app_role(array['secretary', 'admin']))
  with check (public.has_app_role(array['secretary', 'admin']));

drop policy if exists "schedules read assigned users" on public.event_schedules;
create policy "schedules read assigned users" on public.event_schedules
  for select to authenticated
  using (public.has_app_role(array['secretary', 'operations', 'auditor', 'admin']));
drop policy if exists "schedules write secretary" on public.event_schedules;
create policy "schedules write secretary" on public.event_schedules
  for all to authenticated
  using (public.has_app_role(array['secretary', 'admin']))
  with check (public.has_app_role(array['secretary', 'admin']));

drop policy if exists "attendance read assigned users" on public.attendance_records;
create policy "attendance read assigned users" on public.attendance_records
  for select to authenticated
  using (public.has_app_role(array['secretary', 'operations', 'auditor', 'admin']));
drop policy if exists "attendance write secretary" on public.attendance_records;
create policy "attendance write secretary" on public.attendance_records
  for all to authenticated
  using (public.has_app_role(array['secretary', 'admin']))
  with check (public.has_app_role(array['secretary', 'admin']));

drop policy if exists "deleted members readable roles" on public.deleted_members;
create policy "deleted members readable roles" on public.deleted_members
  for select to authenticated
  using (public.has_app_role(array['secretary', 'operations', 'auditor', 'admin']));
drop policy if exists "deleted members secretary writes" on public.deleted_members;
create policy "deleted members secretary writes" on public.deleted_members
  for all to authenticated
  using (public.has_app_role(array['secretary', 'admin']))
  with check (public.has_app_role(array['secretary', 'admin']));

drop policy if exists "audit log read admin auditor" on public.audit_log;
create policy "audit log read admin auditor" on public.audit_log
  for select to authenticated
  using (public.has_app_role(array['auditor', 'admin']));
drop policy if exists "audit log insert assigned users" on public.audit_log;
create policy "audit log insert assigned users" on public.audit_log
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and public.has_app_role(array['secretary', 'operations', 'auditor', 'admin'])
  );

grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.members to authenticated;
grant select, insert, update, delete on public.events to authenticated;
grant select, insert, update, delete on public.event_schedules to authenticated;
grant select, insert, update, delete on public.attendance_records to authenticated;
grant select, insert, update, delete on public.deleted_members to authenticated;
grant select, insert on public.audit_log to authenticated;
grant usage, select on sequence public.audit_log_id_seq to authenticated;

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
        (select email from public.profiles where id = (select auth.uid())),
        now(), now()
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

create or replace function public.move_member_to_trash(p_member_id text)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  member_row public.members%rowtype;
begin
  if not public.has_app_role(array['secretary', 'admin']) then
    raise exception 'Secretary access is required.';
  end if;
  select * into member_row from public.members where member_id = p_member_id for update;
  if not found then raise exception 'Member was not found.'; end if;
  insert into public.deleted_members (member_id, member_data, deleted_by)
  values (member_row.member_id, to_jsonb(member_row), (select email from public.profiles where id = (select auth.uid())));
  delete from public.members where member_id = p_member_id;
end;
$$;

create or replace function public.restore_deleted_member(p_member_id text)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  deleted_row public.deleted_members%rowtype;
begin
  if not public.has_app_role(array['secretary', 'admin']) then
    raise exception 'Secretary access is required.';
  end if;
  select * into deleted_row from public.deleted_members where member_id = p_member_id for update;
  if not found then raise exception 'Member was not found in Trash.'; end if;
  insert into public.members select (jsonb_populate_record(null::public.members, deleted_row.member_data)).*;
  delete from public.deleted_members where member_id = p_member_id;
end;
$$;

grant execute on function public.save_fast_attendance(text, text, date, jsonb) to authenticated;
grant execute on function public.move_member_to_trash(text) to authenticated;
grant execute on function public.restore_deleted_member(text) to authenticated;
revoke execute on function public.save_fast_attendance(text, text, date, jsonb) from public, anon;
revoke execute on function public.move_member_to_trash(text) from public, anon;
revoke execute on function public.restore_deleted_member(text) from public, anon;
