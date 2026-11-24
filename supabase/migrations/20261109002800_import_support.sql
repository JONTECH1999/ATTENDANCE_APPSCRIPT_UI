alter table public.auditing_fund_transactions
  drop constraint if exists auditing_fund_transactions_amount_check;
alter table public.auditing_fund_transactions
  add constraint auditing_fund_transactions_amount_check check (amount >= 0);

create table if not exists public.legacy_sheet_rows (
  sheet_name text not null,
  row_number integer not null,
  row_data jsonb not null,
  imported_at timestamptz not null default now(),
  primary key (sheet_name, row_number)
);

alter table public.legacy_sheet_rows enable row level security;

drop policy if exists "legacy rows readable assigned users" on public.legacy_sheet_rows;
create policy "legacy rows readable assigned users" on public.legacy_sheet_rows
  for select to authenticated
  using (public.has_app_role(array['secretary', 'operations', 'auditor', 'admin']));

drop policy if exists "legacy rows admin writes" on public.legacy_sheet_rows;
create policy "legacy rows admin writes" on public.legacy_sheet_rows
  for all to authenticated
  using (public.has_app_role(array['admin']))
  with check (public.has_app_role(array['admin']));

grant select, insert, update, delete on public.legacy_sheet_rows to authenticated;
