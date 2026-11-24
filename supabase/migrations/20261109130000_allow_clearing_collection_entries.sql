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
  clear_value boolean;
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

    clear_value := coalesce(item ->> 'clear', 'false') = 'true';
    date_value := nullif(item ->> 'collectionDate', '')::date;
    planned_value := coalesce(nullif(item ->> 'plannedAmount', '')::numeric, 0);
    paid_value := coalesce(nullif(item ->> 'paidAmount', '')::numeric, 0);
    status_value := coalesce(nullif(item ->> 'status', ''), 'Not paid');
    reason_value := left(coalesce(item ->> 'reason', ''), 500);
    name_value := coalesce(nullif(item ->> 'name', ''), old_row.name);

    if clear_value then
      date_value := null;
      planned_value := 0;
      paid_value := 0;
      status_value := 'Not paid';
      reason_value := '';
    else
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
        name_value, case when clear_value then 'Collection cleared' else 'Collection updated' end,
        old_row.collection_date, date_value, old_row.planned_amount, planned_value,
        old_row.paid_amount, paid_value, old_row.status, status_value,
        old_row.reason, reason_value
      );
    end if;
    saved_count := saved_count + 1;
  end loop;
  return jsonb_build_object('saved', saved_count);
end;
$$;

grant execute on function public.save_auditing_collections(text, jsonb) to authenticated;
revoke execute on function public.save_auditing_collections(text, jsonb) from public, anon;
