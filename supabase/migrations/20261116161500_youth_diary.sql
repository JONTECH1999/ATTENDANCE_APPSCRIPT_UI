create table if not exists public.diary_topics (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 80),
  music_path text,
  audio_start_seconds double precision not null default 0,
  audio_end_seconds double precision,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint diary_topics_audio_segment_check check (
    audio_start_seconds >= 0
    and audio_start_seconds < 'Infinity'::double precision
    and (
      audio_end_seconds is null
      or (
        audio_end_seconds > audio_start_seconds
        and audio_end_seconds < 'Infinity'::double precision
      )
    )
  )
);

create table if not exists public.diary_items (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references public.diary_topics(id) on delete cascade,
  media_path text not null,
  media_type text not null check (media_type in ('image', 'video')),
  caption text not null default '' check (length(caption) <= 500),
  created_at timestamptz not null default now()
);

create index if not exists diary_topics_updated_at_idx
  on public.diary_topics (updated_at desc);
create index if not exists diary_items_topic_created_at_idx
  on public.diary_items (topic_id, created_at, id);

alter table public.diary_topics enable row level security;
alter table public.diary_items enable row level security;
revoke all on table public.diary_topics, public.diary_items from public, anon, authenticated;
grant all on table public.diary_topics, public.diary_items to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'youth-diary',
  'youth-diary',
  true,
  26214400,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'audio/mpeg',
    'audio/mp4',
    'audio/x-m4a',
    'audio/wav',
    'audio/x-wav'
  ]
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
