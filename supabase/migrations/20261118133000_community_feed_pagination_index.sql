create index if not exists community_posts_locale_created_at_id_idx
  on public.community_posts (locale, created_at desc, id desc);
