create table if not exists public.deleted_events (
  event_id text primary key,
  event_data jsonb not null,
  schedules_data jsonb not null default '[]'::jsonb,
  deleted_at timestamptz not null default now(),
  deleted_by text not null default ''
);

create table if not exists public.deleted_schedules (
  schedule_id text primary key,
  schedule_data jsonb not null,
  deleted_at timestamptz not null default now(),
  deleted_by text not null default ''
);

create table if not exists public.deleted_event_history (
  archive_id text primary key,
  occurrence_key text not null,
  event_id text not null,
  schedule_id text not null default '',
  event_name text not null default '',
  event_date text not null default '',
  schedule_name text not null default '',
  record_count integer not null default 0,
  attendance_records jsonb not null default '[]'::jsonb,
  deleted_at timestamptz not null default now(),
  deleted_by text not null default ''
);

create table if not exists public.cleaner_assignments (
  assignment_id text primary key,
  event_date date not null,
  event_label text not null,
  member_id text not null,
  member_name text not null default '',
  assigned_at timestamptz not null default now(),
  unique (event_date, event_label, member_id)
);

create table if not exists public.app_settings (
  setting_key text primary key,
  setting_value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

create table if not exists public.auditing_collections (
  record_id text primary key,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  member_id text not null,
  name text not null default '',
  collection_date date,
  planned_amount numeric(12,2) not null default 0 check (planned_amount >= 0),
  paid_amount numeric(12,2) not null default 0 check (paid_amount >= 0),
  status text not null default 'Not paid' check (status in ('Paid', 'Not paid')),
  reason text not null default '',
  updated_at timestamptz not null default now(),
  updated_by text not null default '',
  unique (month, member_id)
);

create table if not exists public.auditing_fund_transactions (
  transaction_id text primary key,
  date date not null,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  type text not null check (type in ('Opening Balance', 'Income', 'Remittance', 'Expense', 'Allocation')),
  category text not null default '',
  amount numeric(12,2) not null check (amount > 0),
  description text not null default '',
  created_at timestamptz not null default now(),
  created_by text not null default ''
);

create table if not exists public.auditing_collection_history (
  id text primary key,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  changed_at timestamptz not null default now(),
  changed_by text not null default '',
  member_id text not null,
  name text not null default '',
  action text not null,
  previous_date date,
  collection_date date,
  previous_planned numeric(12,2) not null default 0,
  planned numeric(12,2) not null default 0,
  previous_paid numeric(12,2) not null default 0,
  paid numeric(12,2) not null default 0,
  previous_status text not null default '',
  status text not null default '',
  previous_reason text not null default '',
  reason text not null default ''
);

create index if not exists deleted_event_history_occurrence_idx
  on public.deleted_event_history (occurrence_key);
create index if not exists cleaner_assignments_date_idx
  on public.cleaner_assignments (event_date, event_label);
create index if not exists auditing_collections_month_idx
  on public.auditing_collections (month, member_id);
create index if not exists auditing_fund_month_idx
  on public.auditing_fund_transactions (month, date);
create index if not exists auditing_history_month_idx
  on public.auditing_collection_history (month, changed_at desc);

alter table public.deleted_events enable row level security;
alter table public.deleted_schedules enable row level security;
alter table public.deleted_event_history enable row level security;
alter table public.cleaner_assignments enable row level security;
alter table public.app_settings enable row level security;
alter table public.auditing_collections enable row level security;
alter table public.auditing_fund_transactions enable row level security;
alter table public.auditing_collection_history enable row level security;

create policy "event trash readable assigned users" on public.deleted_events
  for select to authenticated
  using (public.has_app_role(array['secretary', 'operations', 'auditor', 'admin']));
create policy "event trash writable secretary" on public.deleted_events
  for all to authenticated
  using (public.has_app_role(array['secretary', 'admin']))
  with check (public.has_app_role(array['secretary', 'admin']));

create policy "schedule trash readable assigned users" on public.deleted_schedules
  for select to authenticated
  using (public.has_app_role(array['secretary', 'operations', 'auditor', 'admin']));
create policy "schedule trash writable secretary" on public.deleted_schedules
  for all to authenticated
  using (public.has_app_role(array['secretary', 'admin']))
  with check (public.has_app_role(array['secretary', 'admin']));

create policy "history trash readable assigned users" on public.deleted_event_history
  for select to authenticated
  using (public.has_app_role(array['secretary', 'operations', 'auditor', 'admin']));
create policy "history trash writable secretary" on public.deleted_event_history
  for all to authenticated
  using (public.has_app_role(array['secretary', 'admin']))
  with check (public.has_app_role(array['secretary', 'admin']));

create policy "cleaners readable operations" on public.cleaner_assignments
  for select to authenticated
  using (public.has_app_role(array['operations', 'admin']));
create policy "cleaners writable operations" on public.cleaner_assignments
  for all to authenticated
  using (public.has_app_role(array['operations', 'admin']))
  with check (public.has_app_role(array['operations', 'admin']));

create policy "app settings readable assigned users" on public.app_settings
  for select to authenticated
  using (public.has_app_role(array['secretary', 'operations', 'auditor', 'admin']));
create policy "app settings writable assigned users" on public.app_settings
  for all to authenticated
  using (public.has_app_role(array['secretary', 'operations', 'auditor', 'admin']))
  with check (public.has_app_role(array['secretary', 'operations', 'auditor', 'admin']));

create policy "auditing readable auditor" on public.auditing_collections
  for select to authenticated
  using (public.has_app_role(array['auditor', 'admin']));
create policy "auditing writable auditor" on public.auditing_collections
  for all to authenticated
  using (public.has_app_role(array['auditor', 'admin']))
  with check (public.has_app_role(array['auditor', 'admin']));

create policy "fund transactions readable auditor" on public.auditing_fund_transactions
  for select to authenticated
  using (public.has_app_role(array['auditor', 'admin']));
create policy "fund transactions writable auditor" on public.auditing_fund_transactions
  for all to authenticated
  using (public.has_app_role(array['auditor', 'admin']))
  with check (public.has_app_role(array['auditor', 'admin']));

create policy "collection history readable auditor" on public.auditing_collection_history
  for select to authenticated
  using (public.has_app_role(array['auditor', 'admin']));
create policy "collection history writable auditor" on public.auditing_collection_history
  for all to authenticated
  using (public.has_app_role(array['auditor', 'admin']))
  with check (public.has_app_role(array['auditor', 'admin']));

grant select, insert, update, delete on public.deleted_events to authenticated;
grant select, insert, update, delete on public.deleted_schedules to authenticated;
grant select, insert, update, delete on public.deleted_event_history to authenticated;
grant select, insert, update, delete on public.cleaner_assignments to authenticated;
grant select, insert, update, delete on public.app_settings to authenticated;
grant select, insert, update, delete on public.auditing_collections to authenticated;
grant select, insert, update, delete on public.auditing_fund_transactions to authenticated;
grant select, insert, update, delete on public.auditing_collection_history to authenticated;

create or replace function public.save_auditing_collections(p_month text, p_records jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  item jsonb;
  old_row public.auditing_collections%rowtype;
  member_id_value text;
  date_value date;
  planned_value numeric(12,2);
  paid_value numeric(12,2);
  status_value text;
  reason_value text;
  name_value text;
  user_email text;
  record_count integer := 0;
  saved_count integer := 0;
  seen_ids text[] := array[]::text[];
  not_applicable jsonb;
begin
  if not public.has_app_role(array['auditor', 'admin']) then
    raise exception 'Auditor access is required.';
  end if;
  if p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' or jsonb_typeof(p_records) <> 'array' then
    raise exception 'Collection records are invalid.';
  end if;
  if jsonb_array_length(p_records) > 1000 then raise exception 'Too many collection records.'; end if;
  select setting_value into not_applicable from public.app_settings where setting_key = 'auditing_not_applicable';
  select email into user_email from public.profiles where id = (select auth.uid());

  for item in select value from jsonb_array_elements(p_records)
  loop
    member_id_value := trim(coalesce(item ->> 'memberId', ''));
    if member_id_value = '' or member_id_value = any(seen_ids) then
      raise exception 'Collection records must contain unique Member IDs.';
    end if;
    seen_ids := array_append(seen_ids, member_id_value);
    if coalesce(not_applicable, '[]'::jsonb) ? member_id_value then
      raise exception '% is marked Not Applicable to Share.', member_id_value;
    end if;
    select * into old_row from public.auditing_collections
      where month = p_month and member_id = member_id_value for update;
    if not found then
      raise exception 'Member % is not in the % register. Refresh and sync the register first.', member_id_value, p_month;
    end if;
    date_value := nullif(item ->> 'collectionDate', '')::date;
    planned_value := coalesce(nullif(item ->> 'plannedAmount', '')::numeric, 0);
    paid_value := coalesce(nullif(item ->> 'paidAmount', '')::numeric, 0);
    status_value := coalesce(nullif(item ->> 'status', ''), 'Not paid');
    reason_value := left(coalesce(item ->> 'reason', ''), 500);
    name_value := coalesce(nullif(item ->> 'name', ''), old_row.name);
    if date_value is null or to_char(date_value, 'YYYY-MM') <> p_month or extract(dow from date_value) <> 6 then
      raise exception 'Choose a Saturday within % for %.', p_month, member_id_value;
    end if;
    if planned_value < 0 or paid_value < 0 or status_value not in ('Paid', 'Not paid') then
      raise exception 'The collection amounts or status for % are invalid.', member_id_value;
    end if;
    if status_value = 'Paid' and (paid_value <= 0 or planned_value > 0 and paid_value < planned_value) then
      raise exception 'The paid collection for % is incomplete.', member_id_value;
    end if;
    if status_value = 'Not paid' and (planned_value <= 0 or paid_value >= planned_value) then
      raise exception 'The not-paid collection for % is invalid.', member_id_value;
    end if;

    update public.auditing_collections set
      name = name_value, collection_date = date_value, planned_amount = planned_value,
      paid_amount = paid_value, status = status_value, reason = reason_value,
      updated_at = now(), updated_by = coalesce(user_email, '')
      where record_id = old_row.record_id;

    if old_row.collection_date is distinct from date_value
      or old_row.planned_amount is distinct from planned_value
      or old_row.paid_amount is distinct from paid_value
      or old_row.status is distinct from status_value
      or old_row.reason is distinct from reason_value then
      insert into public.auditing_collection_history (
        id, month, changed_at, changed_by, member_id, name, action,
        previous_date, collection_date, previous_planned, planned, previous_paid, paid,
        previous_status, status, previous_reason, reason
      ) values (
        gen_random_uuid()::text, p_month, now(), coalesce(user_email, ''), member_id_value,
        name_value, 'Collection updated', old_row.collection_date, date_value,
        old_row.planned_amount, planned_value, old_row.paid_amount, paid_value,
        old_row.status, status_value, old_row.reason, reason_value
      );
    end if;
    record_count := record_count + 1;
    saved_count := saved_count + 1;
  end loop;
  return jsonb_build_object('saved', saved_count);
end;
$$;

grant execute on function public.save_auditing_collections(text, jsonb) to authenticated;
revoke execute on function public.save_auditing_collections(text, jsonb) from public, anon;
