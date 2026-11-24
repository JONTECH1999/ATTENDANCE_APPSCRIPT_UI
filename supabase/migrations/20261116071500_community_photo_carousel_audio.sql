alter table public.community_posts
  add column if not exists media_paths text[] not null default '{}',
  add column if not exists audio_path text;

alter table public.community_posts
  drop constraint if exists community_posts_media_type_check;

alter table public.community_posts
  add constraint community_posts_media_type_check
  check (media_type in ('image', 'video', 'carousel'));

alter table public.community_posts
  add constraint community_posts_media_payload_check
  check (
    (
      media_type = 'carousel'
      and cardinality(media_paths) between 2 and 10
      and audio_path is not null
    )
    or (
      media_type in ('image', 'video')
      and cardinality(media_paths) = 0
      and audio_path is null
    )
  );

update storage.buckets
set allowed_mime_types = array[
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
where id = 'community-posts';
