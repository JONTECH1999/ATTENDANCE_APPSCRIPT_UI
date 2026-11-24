create extension if not exists pgcrypto;

create table if not exists public.officers_lineup (
  id uuid primary key default gen_random_uuid(),
  locale text not null default 'Ascoville',
  title text not null check (length(trim(title)) between 1 and 100),
  title_order integer not null default 999,
  display_order integer not null default 1,
  full_name text not null default '' check (length(full_name) <= 160),
  photo_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (locale, title, display_order)
);

create index if not exists officers_lineup_locale_order_idx
  on public.officers_lineup (locale, title_order, display_order);

alter table public.officers_lineup enable row level security;
revoke all on table public.officers_lineup from public, anon, authenticated;
grant all on table public.officers_lineup to service_role;

insert into public.officers_lineup (locale, title, title_order, display_order, full_name)
values
  ('Ascoville', 'PRESIDENT', 1, 1, 'Bro. Aljon Alonzo'),
  ('Ascoville', 'VP INTERNAL', 2, 1, 'Bro. Dhave Tuliao'),
  ('Ascoville', 'VP EXTERNAL', 3, 1, 'Bro. Exur Gundaya'),
  ('Ascoville', 'ADMIN RECORDS', 4, 1, 'Sis. Careline M. Igay'),
  ('Ascoville', 'ADMIN MEMBERSHIP', 5, 1, 'Sis. Celestina M. Igay'),
  ('Ascoville', 'ADMIN MEMBERSHIP', 5, 2, 'Sis. Florwyn Nicole Formilleza'),
  ('Ascoville', 'ADMIN COMMUNICATION', 6, 1, 'Sis. Jaira Española'),
  ('Ascoville', 'FINANCE TREASURER', 7, 1, 'Bro. Eman Sumawang'),
  ('Ascoville', 'FINANCE AUDITOR', 8, 1, 'Sis. Angelica Alborte'),
  ('Ascoville', 'FINANCE AUDITOR', 8, 2, 'Sis. Hyacinth Tomias'),
  ('Ascoville', 'PROJECT COORDINATOR', 9, 1, 'Bro. Earl John Oasan'),
  ('Ascoville', 'OPERATIONS-EVENTS', 10, 1, 'Bro. Vincent Nuñez'),
  ('Ascoville', 'OPERATIONS-MEDIA TECH', 11, 1, ''),
  ('Ascoville', 'OPERATIONS-SOCMED', 12, 1, 'Sis. Madel Sabandeja'),
  ('Ascoville', 'OPERATIONS-EDITOR', 13, 1, '')
on conflict (locale, title, display_order) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'officer-profiles',
  'officer-profiles',
  true,
  3145728,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
