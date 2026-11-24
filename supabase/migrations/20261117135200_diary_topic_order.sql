alter table public.diary_topics
  add column if not exists display_order integer;

with ranked_topics as (
  select
    id,
    row_number() over (order by updated_at desc, created_at desc, id) - 1 as display_order
  from public.diary_topics
)
update public.diary_topics as topics
set display_order = ranked_topics.display_order
from ranked_topics
where topics.id = ranked_topics.id
  and topics.display_order is null;

alter table public.diary_topics
  alter column display_order set default 0,
  alter column display_order set not null;

create index if not exists diary_topics_display_order_idx
  on public.diary_topics (display_order, id);

create or replace function public.reorder_diary_topics(p_topic_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  topic_count integer;
  supplied_count integer;
  unique_count integer;
begin
  if p_topic_ids is null then
    raise exception 'Diary topic order is required.';
  end if;

  supplied_count := cardinality(p_topic_ids);
  select count(*) into topic_count from public.diary_topics;
  select count(distinct topic_id)
    into unique_count
    from unnest(p_topic_ids) as requested(topic_id);

  if supplied_count <> topic_count
    or unique_count <> supplied_count
    or exists (
      select 1
      from unnest(p_topic_ids) as requested(topic_id)
      left join public.diary_topics as topics on topics.id = requested.topic_id
      where topics.id is null
    ) then
    raise exception 'Diary topic order must include each topic exactly once.';
  end if;

  update public.diary_topics as topics
  set display_order = requested.position - 1
  from unnest(p_topic_ids) with ordinality as requested(topic_id, position)
  where topics.id = requested.topic_id;
end;
$$;

revoke all on function public.reorder_diary_topics(uuid[]) from public, anon, authenticated;
grant execute on function public.reorder_diary_topics(uuid[]) to service_role;
