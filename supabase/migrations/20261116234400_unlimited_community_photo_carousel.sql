alter table public.community_posts
  drop constraint if exists community_posts_media_payload_check;

alter table public.community_posts
  add constraint community_posts_media_payload_check
  check (
    (
      media_type = 'carousel'
      and cardinality(media_paths) >= 2
      and audio_path is not null
    )
    or (
      media_type in ('image', 'video')
      and cardinality(media_paths) = 0
      and audio_path is null
    )
  );
