alter table public.community_posts
  add column if not exists audio_start_seconds double precision not null default 0,
  add column if not exists audio_end_seconds double precision;

alter table public.community_posts
  drop constraint if exists community_posts_audio_segment_check;

alter table public.community_posts
  add constraint community_posts_audio_segment_check
  check (
    audio_start_seconds >= 0
    and audio_start_seconds < 'Infinity'::double precision
    and (
      audio_end_seconds is null
      or (
        audio_end_seconds > audio_start_seconds
        and audio_end_seconds < 'Infinity'::double precision
      )
    )
  );
