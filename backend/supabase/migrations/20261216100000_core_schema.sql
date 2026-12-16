-- =====================================================================
-- BoticX Labs Office CRM — 1/5 Core schema (enums + tables)
-- =====================================================================

-- ---------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------
create type public.app_role          as enum ('super_admin', 'hr', 'manager', 'accounts', 'employee');
create type public.employment_status as enum ('active', 'on_notice', 'exited', 'absconding');
create type public.employment_type   as enum ('full_time', 'part_time', 'intern', 'consultant');
create type public.gender            as enum ('male', 'female', 'other');
create type public.leave_status      as enum ('pending', 'approved', 'rejected', 'cancelled');
create type public.half_day_session  as enum ('first_half', 'second_half');
create type public.attendance_status as enum ('present', 'absent', 'half_day', 'on_leave', 'holiday', 'weekly_off');
create type public.attendance_source as enum ('web', 'manual', 'biometric', 'system', 'regularized');
create type public.request_status    as enum ('pending', 'approved', 'rejected');
create type public.payroll_status    as enum ('draft', 'approved', 'paid');
create type public.adjustment_type   as enum ('earning', 'deduction');
create type public.asset_status      as enum ('in_stock', 'issued', 'returned', 'damaged', 'lost');
create type public.expense_status    as enum ('pending', 'approved', 'rejected', 'paid');
create type public.checklist_kind    as enum ('joining', 'exit');
create type public.checklist_status  as enum ('pending', 'done', 'na');
create type public.kra_status        as enum ('draft', 'active', 'self_assessed', 'manager_reviewed', 'hr_reviewed', 'approved', 'closed');
create type public.separation_type   as enum ('resignation', 'termination', 'end_of_contract', 'absconding');
create type public.fnf_status        as enum ('pending', 'calculated', 'approved', 'paid');
create type public.policy_status     as enum ('draft', 'approved', 'archived');
create type public.compliance_freq   as enum ('monthly', 'annual', 'as_applicable');

-- ---------------------------------------------------------------------
-- Company settings (exactly one row, id = 1) — mirrors the "HR Settings" sheet
-- ---------------------------------------------------------------------
create table public.company_settings (
  id                         smallint primary key default 1 check (id = 1),
  company_name               text not null default 'BoticX Labs',
  legal_name                 text default 'BoticX Labs LLP',
  address                    text,
  email                      text,
  phone                      text,
  website                    text,
  logo_url                   text,
  llpin                      text,
  gstin                      text,
  pan                        text,
  tan                        text,
  signatory_name             text,
  signatory_designation      text not null default 'Director',
  emp_code_prefix            text not null default 'BTX-',

  -- Attendance
  late_grace_minutes         int  not null default 15,
  late_marks_per_half_day    int  not null default 3,     -- 3 late marks in a month = 0.5 day LOP
  half_day_threshold_minutes int  not null default 240,   -- worked < 4 h = half day
  wfh_days_per_month         int  not null default 4,
  strict_attendance          boolean not null default false,  -- unmarked working day = LOP
  regularization_window_days int  not null default 2,

  -- Employment terms
  probation_months           int  not null default 6,
  notice_days_probation      int  not null default 15,
  notice_days_confirmed      int  not null default 30,
  comp_off_validity_days     int  not null default 30,
  fnf_days                   int  not null default 30,
  salary_pay_day             int  not null default 7,

  -- Salary structure split
  basic_pct_of_gross         numeric(5,2) not null default 50,
  hra_pct_of_basic           numeric(5,2) not null default 40,

  -- Statutory (India)
  pf_employee_rate           numeric(5,2)  not null default 12,
  pf_employer_rate           numeric(5,2)  not null default 12,
  pf_wage_ceiling            numeric(12,2) not null default 15000,
  esi_employee_rate          numeric(5,2)  not null default 0.75,
  esi_employer_rate          numeric(5,2)  not null default 3.25,
  esi_wage_limit             numeric(12,2) not null default 21000,
  pt_amount                  numeric(12,2) not null default 0,   -- not levied in Uttar Pradesh
  pt_min_gross               numeric(12,2) not null default 0,
  leave_encashment_divisor   numeric(5,2)  not null default 26,

  -- KRA
  kra_score_cap              numeric(5,2) not null default 120,
  kra_min_items              int not null default 4,
  kra_max_items              int not null default 6,
  kra_min_weight             numeric(5,2) not null default 10,
  kra_max_weight             numeric(5,2) not null default 40,

  -- Insurance
  insurance_renewal_alert_days int not null default 30,

  -- Reimbursement limits
  two_wheeler_rate_per_km    numeric(8,2)  not null default 4,
  four_wheeler_rate_per_km   numeric(8,2)  not null default 9,
  outstation_da_per_day      numeric(10,2) not null default 1000,
  hotel_limit_per_night      numeric(10,2) not null default 3000,
  mobile_internet_cap        numeric(10,2) not null default 1000,
  claim_window_days          int not null default 30,

  updated_at                 timestamptz not null default now()
);
insert into public.company_settings default values;

-- Regions: per-country calendar, hours, timezone, currency and statutory rules
create table public.regions (
  id                uuid primary key default gen_random_uuid(),
  code              text not null unique,             -- IN, NP
  name              text not null,
  timezone          text not null,
  currency          text not null default 'INR',
  weekly_offs       smallint[] not null default '{0}',  -- 0 = Sunday ... 6 = Saturday
  off_saturdays     smallint[] not null default '{}',   -- e.g. {2,4} = 2nd & 4th Saturday off
  office_start_time time not null default '10:00',
  office_end_time   time not null default '19:00',
  indian_statutory  boolean not null default true,      -- PF / ESIC / PT apply
  is_default        boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create unique index regions_one_default on public.regions (is_default) where is_default;

-- ---------------------------------------------------------------------
-- Organisation
-- ---------------------------------------------------------------------
create table public.departments (
  id               uuid primary key default gen_random_uuid(),
  name             text not null unique,
  description      text,
  head_employee_id uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table public.designations (
  id            uuid primary key default gen_random_uuid(),
  title         text not null,
  department_id uuid references public.departments(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (title, department_id)
);

-- Directory-level info (visible to every logged-in employee)
create table public.employees (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid unique references auth.users(id) on delete set null,
  emp_code             text not null unique,                 -- BTX-001 (auto if omitted)
  first_name           text not null,
  last_name            text,
  full_name            text generated always as (trim(first_name || ' ' || coalesce(last_name, ''))) stored,
  email                text not null,                        -- official email (login)
  phone                text,
  gender               public.gender,
  date_of_birth        date,
  date_of_joining      date not null,
  probation_end_date   date,                                 -- default: joining + probation_months
  confirmation_date    date,                                 -- set when confirmed
  date_of_exit         date,
  region_id            uuid not null references public.regions(id),
  department_id        uuid references public.departments(id)  on delete set null,
  designation_id       uuid references public.designations(id) on delete set null,
  reporting_manager_id uuid references public.employees(id)    on delete set null,
  employment_type      public.employment_type   not null default 'full_time',
  status               public.employment_status not null default 'active',
  work_location        text,
  avatar_url           text,
  remarks              text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint employees_exit_after_join check (date_of_exit is null or date_of_exit >= date_of_joining),
  constraint employees_not_own_manager check (reporting_manager_id is null or reporting_manager_id <> id)
);
create unique index employees_email_key on public.employees (lower(email));
create index employees_department_idx on public.employees (department_id);
create index employees_manager_idx    on public.employees (reporting_manager_id);
create index employees_region_idx     on public.employees (region_id);

alter table public.departments
  add constraint departments_head_employee_fk
  foreign key (head_employee_id) references public.employees(id) on delete set null;

-- Private info (self + HR/Accounts only)
create table public.employee_sensitive (
  employee_id                uuid primary key references public.employees(id) on delete cascade,
  personal_email             text,
  current_address            text,
  permanent_address          text,
  emergency_contact_name     text,
  emergency_contact_relation text,
  emergency_contact_phone    text,
  nominee_name               text,
  nominee_relation           text,
  blood_group                text,
  marital_status             text,
  pan_number                 text,
  aadhaar_last4              text check (aadhaar_last4 is null or aadhaar_last4 ~ '^[0-9]{4}$'),  -- policy: store last 4 only
  uan_number                 text,
  pf_number                  text,
  esi_number                 text,
  bank_name                  text,
  bank_account_number        text,
  bank_ifsc                  text,
  bank_branch                text,
  account_holder_name        text,
  updated_at                 timestamptz not null default now()
);

create table public.user_roles (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       public.app_role not null,
  created_at timestamptz not null default now(),
  unique (user_id, role)
);

create table public.employee_documents (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  doc_type    text not null,   -- pan, aadhaar_masked, education, experience, relieving, cheque, photo, offer_letter ...
  title       text,
  file_path   text not null,   -- inside the 'employee-documents' bucket
  verified    boolean not null default false,
  uploaded_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index employee_documents_employee_idx on public.employee_documents (employee_id);

-- ---------------------------------------------------------------------
-- Holidays & leave
-- ---------------------------------------------------------------------
create table public.holidays (
  id           uuid primary key default gen_random_uuid(),
  holiday_date date not null,
  name         text not null,
  region_id    uuid references public.regions(id) on delete cascade,  -- null = all regions
  is_optional  boolean not null default false,
  note         text,
  created_at   timestamptz not null default now(),
  unique nulls not distinct (holiday_date, region_id)
);

create table public.leave_types (
  id                        uuid primary key default gen_random_uuid(),
  code                      text not null unique,   -- CL, SL, EL, ML, PL, CO, LOP
  name                      text not null,
  description               text,
  annual_quota              numeric(5,1),           -- null = not tracked by balance
  accrual_per_month         numeric(5,2),           -- e.g. EL 1.25: only accrued days are usable
  is_paid                   boolean not null default true,
  carry_forward             boolean not null default false,
  max_carry_forward         numeric(5,1),
  encashable_at_exit        boolean not null default false,
  allow_half_day            boolean not null default true,
  max_consecutive_days      numeric(5,1),           -- CL: 3
  min_notice_days           int not null default 0, -- days in advance to apply
  notice_applies_from_days  numeric(5,1) not null default 0,  -- EL: 7 days notice only for 3+ day leave
  certificate_after_days    numeric(5,1),           -- SL: certificate if > 2 days
  allowed_in_probation      boolean not null default true,
  counts_calendar_days      boolean not null default false,   -- maternity: 182 calendar days
  eligible_gender           public.gender,
  eligible_employment_types public.employment_type[],         -- null = all
  is_comp_off               boolean not null default false,
  is_active                 boolean not null default true,
  sort_order                int not null default 0,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now()
);

create table public.leave_balances (
  id              uuid primary key default gen_random_uuid(),
  employee_id     uuid not null references public.employees(id) on delete cascade,
  leave_type_id   uuid not null references public.leave_types(id) on delete cascade,
  year            int  not null,
  allocated       numeric(5,1) not null default 0,
  carried_forward numeric(5,1) not null default 0,
  adjustment      numeric(5,1) not null default 0,   -- manual +/- by HR
  used            numeric(5,1) not null default 0,   -- maintained by trigger
  available       numeric(5,1) generated always as (allocated + carried_forward + adjustment - used) stored,
  updated_at      timestamptz not null default now(),
  unique (employee_id, leave_type_id, year)
);

create table public.leave_requests (
  id                uuid primary key default gen_random_uuid(),
  employee_id       uuid not null references public.employees(id) on delete cascade,
  leave_type_id     uuid not null references public.leave_types(id) on delete restrict,
  start_date        date not null,
  end_date          date not null,
  is_half_day       boolean not null default false,
  half_day_session  public.half_day_session,
  days              numeric(5,1) not null check (days > 0),
  reason            text,
  document_required boolean not null default false,
  attachment_path   text,                            -- medical certificate etc. ('employee-documents' bucket)
  status            public.leave_status not null default 'pending',
  reviewed_by       uuid references public.employees(id) on delete set null,
  reviewed_at       timestamptz,
  review_note       text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint leave_dates_valid    check (end_date >= start_date),
  constraint leave_same_year      check (extract(year from start_date) = extract(year from end_date)),
  constraint leave_half_day_valid check (not is_half_day or (start_date = end_date and half_day_session is not null))
);
create index leave_requests_employee_idx on public.leave_requests (employee_id, start_date);
create index leave_requests_status_idx   on public.leave_requests (status);

-- Comp off: credit earned for approved work on a weekly off / holiday
create table public.comp_off_credits (
  id                    uuid primary key default gen_random_uuid(),
  employee_id           uuid not null references public.employees(id) on delete cascade,
  work_date             date not null,
  reason                text,
  status                public.request_status not null default 'pending',
  reviewed_by           uuid references public.employees(id) on delete set null,
  reviewed_at           timestamptz,
  review_note           text,
  expires_on            date not null,
  used_leave_request_id uuid references public.leave_requests(id) on delete set null,
  created_at            timestamptz not null default now(),
  unique (employee_id, work_date)
);

-- ---------------------------------------------------------------------
-- Attendance
-- ---------------------------------------------------------------------
create table public.attendance (
  id              uuid primary key default gen_random_uuid(),
  employee_id     uuid not null references public.employees(id) on delete cascade,
  attendance_date date not null,
  check_in        timestamptz,
  check_out       timestamptz,
  status          public.attendance_status not null default 'present',
  is_wfh          boolean not null default false,
  is_late         boolean not null default false,
  work_minutes    int generated always as (
                    case when check_in is not null and check_out is not null
                         then (extract(epoch from (check_out - check_in)) / 60)::int end
                  ) stored,
  source          public.attendance_source not null default 'web',
  note            text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (employee_id, attendance_date),
  constraint attendance_times_valid check (check_in is null or check_out is null or check_out >= check_in)
);
create index attendance_date_idx on public.attendance (attendance_date);

-- Missed punch / correction requests (approved by the reporting manager or HR)
create table public.attendance_regularizations (
  id              uuid primary key default gen_random_uuid(),
  employee_id     uuid not null references public.employees(id) on delete cascade,
  attendance_date date not null,
  check_in        timestamptz,
  check_out       timestamptz,
  requested_status public.attendance_status not null default 'present',
  reason          text not null,
  status          public.request_status not null default 'pending',
  reviewed_by     uuid references public.employees(id) on delete set null,
  reviewed_at     timestamptz,
  review_note     text,
  created_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Payroll
-- ---------------------------------------------------------------------
-- Monthly salary components; the latest row with effective_from <= month end is used.
-- With auto_split, components are derived from annual_gross (Basic 50% of gross, HRA 40% of basic, rest Special).
create table public.salary_structures (
  id                uuid primary key default gen_random_uuid(),
  employee_id       uuid not null references public.employees(id) on delete cascade,
  effective_from    date not null,
  annual_gross      numeric(12,2),
  auto_split        boolean not null default true,
  basic             numeric(12,2) not null default 0 check (basic >= 0),
  hra               numeric(12,2) not null default 0 check (hra >= 0),
  conveyance        numeric(12,2) not null default 0 check (conveyance >= 0),
  medical           numeric(12,2) not null default 0 check (medical >= 0),
  special_allowance numeric(12,2) not null default 0 check (special_allowance >= 0),
  other_allowance   numeric(12,2) not null default 0 check (other_allowance >= 0),
  gross_monthly     numeric(12,2) generated always as
                      (basic + hra + conveyance + medical + special_allowance + other_allowance) stored,
  pf_applicable     boolean not null default true,
  esi_applicable    boolean not null default true,   -- only applied when gross <= ESIC limit
  pt_applicable     boolean not null default true,   -- only applied when pt_amount > 0
  tds_monthly       numeric(12,2) not null default 0 check (tds_monthly >= 0),
  notes             text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (employee_id, effective_from)
);

create table public.payroll_runs (
  id                     uuid primary key default gen_random_uuid(),
  month                  smallint not null check (month between 1 and 12),
  year                   smallint not null check (year between 2000 and 2100),
  status                 public.payroll_status not null default 'draft',
  employee_count         int not null default 0,
  total_gross            numeric(14,2) not null default 0,
  total_deductions       numeric(14,2) not null default 0,
  total_reimbursements   numeric(14,2) not null default 0,
  total_net              numeric(14,2) not null default 0,
  total_employer_cost    numeric(14,2) not null default 0,
  generated_by           uuid references auth.users(id) on delete set null,
  generated_at           timestamptz,
  approved_by            uuid references auth.users(id) on delete set null,
  approved_at            timestamptz,
  paid_at                timestamptz,
  notes                  text,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (month, year)
);

-- One-off earnings (bonus, incentive, arrears) or deductions (advance recovery) for a month
create table public.payroll_adjustments (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  month       smallint not null check (month between 1 and 12),
  year        smallint not null,
  type        public.adjustment_type not null,
  label       text not null,
  amount      numeric(12,2) not null check (amount > 0),
  created_by  uuid references auth.users(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index payroll_adjustments_period_idx on public.payroll_adjustments (year, month);

create table public.payslips (
  id                     uuid primary key default gen_random_uuid(),
  payroll_run_id         uuid not null references public.payroll_runs(id) on delete cascade,
  employee_id            uuid not null references public.employees(id) on delete restrict,
  month                  smallint not null,
  year                   smallint not null,
  currency               text not null default 'INR',
  total_days             numeric(4,1) not null,
  working_days           numeric(4,1) not null default 0,
  paid_days              numeric(5,1) not null,
  lop_days               numeric(5,1) not null default 0,
  late_marks             int not null default 0,
  employee_snapshot      jsonb not null default '{}',
  earnings               jsonb not null default '[]',   -- [{code, label, amount}]
  deductions             jsonb not null default '[]',
  employer_contributions jsonb not null default '[]',
  gross_earnings         numeric(12,2) not null default 0,
  total_deductions       numeric(12,2) not null default 0,
  reimbursements         numeric(12,2) not null default 0,
  net_pay                numeric(12,2) not null default 0,   -- gross - deductions + reimbursements
  employer_cost          numeric(12,2) not null default 0,   -- gross + employer contributions
  pdf_path               text,
  emailed_at             timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (payroll_run_id, employee_id)
);
create index payslips_employee_idx on public.payslips (employee_id, year, month);

-- ---------------------------------------------------------------------
-- Reimbursements
-- ---------------------------------------------------------------------
create table public.expense_claims (
  id              uuid primary key default gen_random_uuid(),
  employee_id     uuid not null references public.employees(id) on delete cascade,
  expense_date    date not null,
  category        text not null,   -- Local Travel, Outstation Travel, Hotel, Outstation DA, Meals (Client), Mobile / Internet, Office Supplies, Other
  description     text,
  from_to         text,
  vehicle_mode    text,            -- Two-wheeler, Four-wheeler, Cab / Public Transport, Train / Bus / Flight
  km              numeric(8,1),
  quantity        numeric(6,1),    -- days (DA) or nights (hotel)
  amount          numeric(12,2) not null check (amount > 0),   -- claimed
  policy_limit    numeric(12,2),   -- computed
  late_submission boolean not null default false,               -- computed: after claim window
  receipt_path    text,            -- 'receipts' bucket
  status          public.expense_status not null default 'pending',
  approved_amount numeric(12,2),
  reviewed_by     uuid references public.employees(id) on delete set null,
  reviewed_at     timestamptz,
  review_note     text,
  pay_month       smallint,
  pay_year        smallint,
  payroll_run_id  uuid references public.payroll_runs(id) on delete set null,
  paid_at         timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index expense_claims_employee_idx on public.expense_claims (employee_id);
create index expense_claims_pay_idx      on public.expense_claims (pay_year, pay_month);

-- ---------------------------------------------------------------------
-- Performance (KRA)
-- ---------------------------------------------------------------------
create table public.kra_rating_bands (
  id                 uuid primary key default gen_random_uuid(),
  min_score          numeric(6,2) not null unique,
  rating             text not null,
  increment_min_pct  numeric(5,2),
  increment_max_pct  numeric(5,2),
  triggers_pip       boolean not null default false,
  sort_order         int not null default 0
);

create table public.kra_reviews (
  id                  uuid primary key default gen_random_uuid(),
  employee_id         uuid not null references public.employees(id) on delete cascade,
  year                smallint not null,
  quarter             smallint not null check (quarter between 1 and 4),
  status              public.kra_status not null default 'draft',
  final_score         numeric(6,2),
  rating              text,
  employee_comment    text,
  manager_remarks     text,
  hr_remarks          text,
  director_remarks    text,
  improvement_points  text,
  agreed_at           timestamptz,
  self_assessed_at    timestamptz,
  manager_reviewed_at timestamptz,
  hr_reviewed_at      timestamptz,
  approved_at         timestamptz,
  approved_by         uuid references auth.users(id) on delete set null,
  closed_at           timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (employee_id, year, quarter)
);

create table public.kra_items (
  id               uuid primary key default gen_random_uuid(),
  review_id        uuid not null references public.kra_reviews(id) on delete cascade,
  title            text not null,
  kpi              text,
  weightage        numeric(5,2) not null check (weightage > 0 and weightage <= 100),
  target           numeric(14,2) not null check (target > 0),
  actual           numeric(14,2),
  proof            text,
  manager_remarks  text,
  sort_order       int not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index kra_items_review_idx on public.kra_items (review_id);

create table public.pips (
  id              uuid primary key default gen_random_uuid(),
  employee_id     uuid not null references public.employees(id) on delete cascade,
  kra_review_id   uuid references public.kra_reviews(id) on delete set null,
  start_date      date not null,
  end_date        date not null,
  goals           text,
  status          text not null default 'active' check (status in ('active','completed','extended','separated')),
  check_ins       jsonb not null default '[]',   -- [{date, note, by}]
  outcome_note    text,
  created_by      uuid references auth.users(id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Joining / exit checklists
-- ---------------------------------------------------------------------
create table public.checklist_templates (
  id          uuid primary key default gen_random_uuid(),
  kind        public.checklist_kind not null,
  item_key    text not null,
  label       text not null,
  responsible text not null,          -- HR, IT, IT / Admin, Accounts, Employee, Manager, HR / Manager
  sort_order  int not null default 0,
  is_active   boolean not null default true,
  unique (kind, item_key)
);

create table public.employee_checklist_items (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  kind        public.checklist_kind not null,
  item_key    text not null,
  label       text not null,
  responsible text not null,
  sort_order  int not null default 0,
  status      public.checklist_status not null default 'pending',
  done_by     uuid references auth.users(id) on delete set null,
  done_at     timestamptz,
  remarks     text,
  unique (employee_id, kind, item_key)
);

-- ---------------------------------------------------------------------
-- Exit & Full-and-Final
-- ---------------------------------------------------------------------
create table public.employee_exits (
  id                     uuid primary key default gen_random_uuid(),
  employee_id            uuid not null unique references public.employees(id) on delete cascade,
  separation_type        public.separation_type not null default 'resignation',
  resignation_date       date not null,
  last_working_day       date not null,
  notice_period_days     int not null,
  notice_served_days     int generated always as (last_working_day - resignation_date) stored,
  notice_shortfall_days  int generated always as (greatest(notice_period_days - (last_working_day - resignation_date), 0)) stored,
  shortfall_waived       boolean not null default false,
  resignation_accepted   boolean not null default false,
  reason                 text,
  exit_interview_notes   text,

  -- FnF (calculated by calculate_fnf, editable by HR/Accounts before approval)
  salary_days_payable    numeric(5,1) not null default 0,
  monthly_gross          numeric(12,2) not null default 0,
  salary_payable         numeric(12,2) not null default 0,
  el_balance_days        numeric(5,1) not null default 0,
  leave_encashment       numeric(12,2) not null default 0,
  notice_recovery        numeric(12,2) not null default 0,
  other_payables         numeric(12,2) not null default 0,
  other_recoveries       numeric(12,2) not null default 0,
  fnf_breakdown          jsonb not null default '{}',
  net_fnf                numeric(12,2) generated always as
                           (salary_payable + leave_encashment + other_payables - notice_recovery - other_recoveries) stored,
  fnf_due_date           date,
  fnf_status             public.fnf_status not null default 'pending',
  fnf_paid_on            date,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  constraint exit_dates_valid check (last_working_day >= resignation_date)
);

-- ---------------------------------------------------------------------
-- Insurance
-- ---------------------------------------------------------------------
create table public.insurance_policies (
  id                 uuid primary key default gen_random_uuid(),
  employee_id        uuid not null references public.employees(id) on delete cascade,
  policy_type        text not null,      -- Group Health (GMC), Group Personal Accident (GPA), Term Life, Other
  insurer            text,
  policy_number      text,
  sum_insured        numeric(14,2),
  annual_premium     numeric(12,2),
  employer_share_pct numeric(5,2) not null default 100,
  employer_cost      numeric(12,2) generated always as (coalesce(annual_premium, 0) * employer_share_pct / 100) stored,
  start_date         date,
  end_date           date,
  dependents_covered text,
  nominee            text,
  ecard_issued       boolean not null default false,
  remarks            text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Office operations
-- ---------------------------------------------------------------------
create table public.announcements (
  id         uuid primary key default gen_random_uuid(),
  title      text not null,
  body       text not null,
  is_pinned  boolean not null default false,
  publish_at timestamptz not null default now(),
  expires_at timestamptz,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.assets (
  id                  uuid primary key default gen_random_uuid(),
  asset_tag           text not null unique,
  asset_type          text not null,     -- Laptop, Mobile Phone, SIM Card, Monitor, Keyboard / Mouse, Headset, ID / Access Card, Other
  brand_model         text,
  serial_number       text,
  purchase_date       date,
  purchase_cost       numeric(12,2),
  status              public.asset_status not null default 'in_stock',
  assigned_to         uuid references public.employees(id) on delete set null,
  issue_date          date,
  condition_at_issue  text,
  return_date         date,
  condition_at_return text,
  remarks             text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Letters, policies, compliance, budget
-- ---------------------------------------------------------------------
create table public.letter_templates (
  code       text primary key,   -- offer, appointment, nda, confirmation, relieving
  title      text not null,
  subject    text,
  body       text not null,      -- {{placeholders}}
  sort_order int not null default 0,
  updated_at timestamptz not null default now()
);

create table public.issued_letters (
  id            uuid primary key default gen_random_uuid(),
  employee_id   uuid not null references public.employees(id) on delete cascade,
  template_code text not null references public.letter_templates(code),
  letter_date   date not null,
  content       text not null,
  file_path     text,
  issued_by     uuid references auth.users(id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now()
);

create table public.policy_documents (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique,     -- HR-00 ... HR-06
  title            text not null,
  summary          text,
  version          text not null default '1.0',
  status           public.policy_status not null default 'draft',
  effective_date   date,
  next_review_date date,
  content          text not null default '',  -- markdown
  sort_order       int not null default 0,
  approved_by      uuid references auth.users(id) on delete set null,
  approved_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table public.policy_acknowledgements (
  id              uuid primary key default gen_random_uuid(),
  policy_id       uuid not null references public.policy_documents(id) on delete cascade,
  employee_id     uuid not null references public.employees(id) on delete cascade,
  policy_version  text not null,
  acknowledged_at timestamptz not null default now(),
  unique (policy_id, employee_id, policy_version)
);

create table public.compliance_items (
  id                uuid primary key default gen_random_uuid(),
  name              text not null,
  authority         text,
  frequency         public.compliance_freq not null,
  due_day           smallint check (due_day between 1 and 31),
  due_month         smallint check (due_month between 1 and 12),
  responsible       text,
  remarks           text,
  last_completed_on date,
  is_active         boolean not null default true,
  sort_order        int not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create table public.budgets (
  id         uuid primary key default gen_random_uuid(),
  month      date not null,     -- first day of month
  category   text not null,     -- Salary & Payroll, Assets, Reimbursements / Operations, Insurance, Other Expenses
  amount     numeric(14,2) not null default 0,
  actual_override numeric(14,2),  -- for 'Other Expenses' entered manually
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (month, category),
  check (extract(day from month) = 1)
);

create table public.audit_logs (
  id         bigint generated always as identity primary key,
  actor_id   uuid,
  action     text not null,
  table_name text not null,
  record_id  text,
  old_data   jsonb,
  new_data   jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_record_idx  on public.audit_logs (table_name, record_id);
create index audit_logs_created_idx on public.audit_logs (created_at desc);
