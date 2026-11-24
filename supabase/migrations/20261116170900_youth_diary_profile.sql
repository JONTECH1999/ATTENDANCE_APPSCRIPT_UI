create table if not exists public.diary_settings (
  id integer primary key check (id = 1),
  profile_image_path text,
  updated_at timestamptz not null default now(),
  constraint diary_settings_profile_image_path_check check (
    profile_image_path is null
    or profile_image_path ~ '^profile/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$'
  )
);

alter table public.diary_settings enable row level security;
revoke all on table public.diary_settings from public, anon, authenticated;
grant all on table public.diary_settings to service_role;

insert into public.diary_settings (id)
values (1)
on conflict (id) do nothing;
