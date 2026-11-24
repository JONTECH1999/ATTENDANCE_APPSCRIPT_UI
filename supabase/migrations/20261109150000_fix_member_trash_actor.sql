create or replace function public.move_member_to_trash(p_member_id text)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  member_row public.members%rowtype;
  actor_email text;
begin
  if not public.has_app_role(array['secretary', 'admin']) then
    raise exception 'Secretary access is required.';
  end if;
  select * into member_row from public.members where member_id = p_member_id for update;
  if not found then raise exception 'Member was not found.'; end if;
  select email into actor_email from public.profiles where id = (select auth.uid());
  insert into public.deleted_members (member_id, member_data, deleted_by)
  values (member_row.member_id, to_jsonb(member_row), coalesce(nullif(trim(actor_email), ''), 'Public visitor'));
  delete from public.members where member_id = p_member_id;
end;
$$;

grant execute on function public.move_member_to_trash(text) to authenticated;
revoke execute on function public.move_member_to_trash(text) from public, anon;
