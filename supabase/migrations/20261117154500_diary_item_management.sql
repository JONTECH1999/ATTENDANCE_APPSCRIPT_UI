alter table public.diary_items
  add column if not exists display_order integer;

with ranked_items as (
  select
    id,
    row_number() over (partition by topic_id order by created_at, id) - 1 as display_order
  from public.diary_items
)
update public.diary_items as items
set display_order = ranked_items.display_order
from ranked_items
where items.id = ranked_items.id
  and items.display_order is null;

alter table public.diary_items
  alter column display_order set default 0,
  alter column display_order set not null;

create index if not exists diary_items_topic_order_idx
  on public.diary_items (topic_id, display_order, created_at, id);

create or replace function public.reorder_diary_items(p_topic_id uuid, p_item_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  item_count integer;
  supplied_count integer;
  unique_count integer;
begin
  if p_topic_id is null or p_item_ids is null then
    raise exception 'Diary photo order is required.';
  end if;

  supplied_count := cardinality(p_item_ids);
  select count(*) into item_count
  from public.diary_items
  where topic_id = p_topic_id;
  select count(distinct item_id) into unique_count
  from unnest(p_item_ids) as requested(item_id);

  if supplied_count <> item_count
    or unique_count <> supplied_count
    or exists (
      select 1
      from unnest(p_item_ids) as requested(item_id)
      left join public.diary_items as items
        on items.id = requested.item_id
        and items.topic_id = p_topic_id
      where items.id is null
    ) then
    raise exception 'Diary photo order must include each item in the topic exactly once.';
  end if;

  update public.diary_items as items
  set display_order = requested.position - 1
  from unnest(p_item_ids) with ordinality as requested(item_id, position)
  where items.id = requested.item_id
    and items.topic_id = p_topic_id;
end;
$$;

revoke all on function public.reorder_diary_items(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.reorder_diary_items(uuid, uuid[]) to service_role;
