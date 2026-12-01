alter table public.cleaner_assignments
  add column if not exists attendance_status text not null default 'present',
  add column if not exists bring_task text not null default '';

alter table public.cleaner_assignments
  drop constraint if exists cleaner_assignments_attendance_status_check,
  add constraint cleaner_assignments_attendance_status_check
    check (attendance_status in ('present', 'absent', 'excused')),
  drop constraint if exists cleaner_assignments_bring_task_check,
  add constraint cleaner_assignments_bring_task_check
    check (length(bring_task) <= 160);

create table if not exists public.cleaner_material_assignments (
  assignment_id text primary key,
  month text not null unique check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  assignments jsonb not null default '[]'::jsonb
    check (jsonb_typeof(assignments) = 'array'),
  updated_at timestamptz not null default now()
);

alter table public.cleaner_material_assignments enable row level security;
revoke all on table public.cleaner_material_assignments from public, anon, authenticated;
grant all on table public.cleaner_material_assignments to service_role;

alter table public.auditing_fund_transactions
  add column if not exists payment_method text not null default '';

alter table public.auditing_fund_transactions
  drop constraint if exists auditing_fund_transactions_type_check,
  add constraint auditing_fund_transactions_type_check
    check (type in ('Opening Balance', 'Income', 'Remittance', 'Expense', 'Allocation', 'Treasurer Handover')),
  drop constraint if exists auditing_fund_transactions_payment_method_check,
  add constraint auditing_fund_transactions_payment_method_check
    check (payment_method in ('', 'Envelope', 'GCash'));
