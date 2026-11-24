alter table public.community_posts
  add column if not exists media_type text not null default 'image'
  check (media_type in ('image', 'video'));

update storage.buckets
set file_size_limit = 26214400,
    allowed_mime_types = array[
      'image/jpeg',
      'image/png',
      'image/webp',
      'video/mp4',
      'video/webm',
      'video/quicktime'
    ]
where id = 'community-posts';
