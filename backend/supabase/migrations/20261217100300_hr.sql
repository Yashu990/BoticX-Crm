-- =====================================================================
-- BoticX Labs Office CRM — 9: HR responsibilities
--   * Warnings, notices and disciplinary records (employee sees and acknowledges own)
--   * Start an appraisal (KRA) cycle for everyone in one step
--   * HR prepares monthly payroll inputs and sends them to Accounts;
--     Accounts (or the Director) generates and submits payroll, HR no longer does
--   * Overview dashboard shared by Director and HR, plus HR pending actions
--   * HR's manual attendance edits are audited
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Disciplinary records
-- ---------------------------------------------------------------------
create table if not exists public.disciplinary_records (
  id                uuid primary key default gen_random_uuid(),
  employee_id       uuid not null references public.employees(id) on delete cascade,
  kind              text not null check (kind in ('verbal_warning','written_warning','show_cause_notice','final_warning',
                                                  'suspension','performance_notice','other')),
  issued_on         date not null default public.local_today(),
  subject           text not null,
  details           text,
  response_due      date,
  attachment_path   text,                        -- 'employee-documents' bucket
  status            text not null default 'open' check (status in ('open','closed')),
  outcome           text,
  closed_on         date,
  issued_by         uuid references auth.users(id) on delete set null default auth.uid(),
  acknowledged_at   timestamptz,
  employee_response text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists disciplinary_records_employee_idx on public.disciplinary_records (employee_id);
create trigger set_updated_at before update on public.disciplinary_records
  for each row execute function public.set_updated_at();
create trigger audit_changes after insert or update or delete on public.disciplinary_records
  for each row execute function public.audit_row_change();
alter table public.disciplinary_records enable row level security;
create policy "read own disciplinary records or as hr" on public.disciplinary_records for select to authenticated
  using (employee_id = public.current_employee_id() or public.is_hr_admin());
create policy "hr manages disciplinary records" on public.disciplinary_records for all to authenticated
  using (public.is_hr_admin()) with check (public.is_hr_admin());

-- The employee acknowledges receipt (and may reply) — they cannot change anything else.
create or replace function public.acknowledge_disciplinary(_id uuid, _response text default null)
returns public.disciplinary_records language plpgsql security definer set search_path = public as $$
declare v_row public.disciplinary_records;
begin
  update public.disciplinary_records
     set acknowledged_at = coalesce(acknowledged_at, now()),
         employee_response = coalesce(nullif(trim(_response), ''), employee_response)
   where id = _id and employee_id = public.current_employee_id()
  returning * into v_row;
  if not found then raise exception 'Record not found'; end if;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------
-- 2. Appraisal cycle: draft KRA reviews for every active employee in one step
-- ---------------------------------------------------------------------
create or replace function public.kra_start_cycle(_year int, _quarter int, _department_id uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform public.assert_role(array['super_admin','hr']::public.app_role[]);
  if _quarter not between 1 and 4 then raise exception 'Quarter must be 1 to 4'; end if;
  insert into public.kra_reviews (employee_id, year, quarter)
  select e.id, _year, _quarter
    from public.employees e
   where e.status = 'active'
     and e.date_of_joining <= (make_date(_year, _quarter * 3, 1) + interval '1 month - 1 day')::date
     and (_department_id is null or e.department_id = _department_id)
  on conflict (employee_id, year, quarter) do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Payroll inputs: HR prepares, Accounts processes
-- ---------------------------------------------------------------------
create table if not exists public.payroll_input_submissions (
  id           uuid primary key default gen_random_uuid(),
  month        smallint not null check (month between 1 and 12),
  year         smallint not null check (year between 2000 and 2100),
  notes        text,
  summary      jsonb not null default '{}',
  submitted_by uuid references auth.users(id) on delete set null default auth.uid(),
  submitted_at timestamptz not null default now(),
  unique (month, year)
);
create trigger audit_changes after insert or update or delete on public.payroll_input_submissions
  for each row execute function public.audit_row_change();
alter table public.payroll_input_submissions enable row level security;
create policy "payroll admin reads payroll inputs" on public.payroll_input_submissions for select to authenticated
  using (public.is_payroll_admin());

-- Everything Accounts needs per employee for a month: attendance, LOP estimate, joiners/exits,
-- salary changes, one-off pay items and requests still pending that could change the numbers.
create or replace function public.payroll_inputs(_month int, _year int)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s      public.company_settings := public.settings();
  v_from date := make_date(_year, _month, 1);
  v_to   date := (make_date(_year, _month, 1) + interval '1 month - 1 day')::date;
  v_rows jsonb;
begin
  perform public.assert_role(array['super_admin','hr','accounts']::public.app_role[]);

  select coalesce(jsonb_agg(r.x || jsonb_build_object(
           'joined_this_month', e.date_of_joining between v_from and v_to,
           'exiting_this_month', e.date_of_exit between v_from and v_to,
           'date_of_joining', e.date_of_joining, 'date_of_exit', e.date_of_exit, 'status', e.status,
           'has_salary', exists (select 1 from public.salary_structures ss where ss.employee_id = e.id and ss.effective_from <= v_to),
           'salary_change', (select jsonb_build_object('effective_from', ss.effective_from, 'annual_gross', ss.annual_gross)
                               from public.salary_structures ss
                              where ss.employee_id = e.id and ss.effective_from between v_from and v_to
                              order by ss.effective_from desc limit 1),
           'earnings', (select coalesce(sum(amount), 0) from public.payroll_adjustments a
                         where a.employee_id = e.id and a.month = _month and a.year = _year and a.type = 'earning'),
           'deductions', (select coalesce(sum(amount), 0) from public.payroll_adjustments a
                           where a.employee_id = e.id and a.month = _month and a.year = _year and a.type = 'deduction'),
           'pending_leave', (select count(*) from public.leave_requests l
                              where l.employee_id = e.id and l.status = 'pending' and l.start_date <= v_to and l.end_date >= v_from),
           'pending_corrections', (select count(*) from public.attendance_regularizations g
                                    where g.employee_id = e.id and g.status = 'pending' and g.attendance_date between v_from and v_to),
           'lop_estimate', (r.x ->> 'unpaid_leave')::numeric + (r.x ->> 'absent')::numeric + 0.5 * (r.x ->> 'half_day')::numeric
                           + floor((r.x ->> 'late_marks')::numeric / greatest(s.late_marks_per_half_day, 1)) * 0.5
                           + case when s.strict_attendance then (r.x ->> 'unmarked')::numeric else 0 end)
         order by e.emp_code), '[]')
    into v_rows
    from jsonb_array_elements(public.attendance_report(v_from, v_to)) r(x)
    join public.employees e on e.id = (r.x ->> 'employee_id')::uuid;

  return jsonb_build_object(
    'month', _month, 'year', _year, 'from', v_from, 'to', v_to,
    'strict_attendance', s.strict_attendance,
    'rows', v_rows,
    'submission', (select jsonb_build_object('submitted_at', p.submitted_at, 'notes', p.notes,
                                             'submitted_by', (select full_name from public.employees where user_id = p.submitted_by))
                     from public.payroll_input_submissions p where p.month = _month and p.year = _year),
    'payroll_status', (select status from public.payroll_runs where month = _month and year = _year));
end;
$$;

-- HR sends (or re-sends) the month's inputs to Accounts.
create or replace function public.submit_payroll_inputs(_month int, _year int, _notes text default null)
returns public.payroll_input_submissions language plpgsql security definer set search_path = public as $$
declare
  v_in  jsonb := public.payroll_inputs(_month, _year);
  v_row public.payroll_input_submissions;
begin
  perform public.assert_role(array['super_admin','hr']::public.app_role[]);
  if (select status from public.payroll_runs where month = _month and year = _year) in ('approved','paid') then
    raise exception 'Payroll for %/% is already approved', _month, _year;
  end if;
  insert into public.payroll_input_submissions (month, year, notes, summary, submitted_by, submitted_at)
  values (_month, _year, nullif(trim(_notes), ''),
          jsonb_build_object(
            'employees', jsonb_array_length(v_in -> 'rows'),
            'joiners', (select count(*) from jsonb_array_elements(v_in -> 'rows') x where (x ->> 'joined_this_month')::boolean),
            'exits', (select count(*) from jsonb_array_elements(v_in -> 'rows') x where (x ->> 'exiting_this_month')::boolean),
            'lop_days', (select coalesce(sum((x ->> 'lop_estimate')::numeric), 0) from jsonb_array_elements(v_in -> 'rows') x),
            'missing_salary', (select count(*) from jsonb_array_elements(v_in -> 'rows') x where not (x ->> 'has_salary')::boolean),
            'pending_requests', (select coalesce(sum((x ->> 'pending_leave')::int + (x ->> 'pending_corrections')::int), 0)
                                   from jsonb_array_elements(v_in -> 'rows') x)),
          auth.uid(), now())
  on conflict (month, year) do update
     set notes = excluded.notes, summary = excluded.summary, submitted_by = excluded.submitted_by, submitted_at = now()
  returning * into v_row;
  return v_row;
end;
$$;

-- Accounts (or the Director) generates and submits payroll; HR no longer does.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.generate_payroll(int,int)'::regprocedure);
  n := replace(d, $r$array['super_admin','hr','accounts']::public.app_role[]$r$, $r$array['super_admin','accounts']::public.app_role[]$r$);
  if n = d then raise exception 'generate_payroll: role check not found'; end if;
  execute n;
end $$;

create or replace function public.submit_payroll(_run_id uuid)
returns public.payroll_runs language plpgsql security definer set search_path = public as $$
declare v_run public.payroll_runs;
begin
  perform public.assert_role(array['super_admin','accounts']::public.app_role[]);
  update public.payroll_runs
     set submitted_at = now(), submitted_by = auth.uid()
   where id = _run_id and status = 'draft'
  returning * into v_run;
  if not found then raise exception 'Payroll run not found or not in draft'; end if;
  return v_run;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Overview dashboard for Director and HR; HR pending actions
-- ---------------------------------------------------------------------
alter function public.director_dashboard() rename to overview_dashboard;
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.overview_dashboard()'::regprocedure);
  n := replace(d, $r$assert_role(array['super_admin']::public.app_role[])$r$, $r$assert_role(array['super_admin','hr']::public.app_role[])$r$);
  if n = d then raise exception 'overview_dashboard: role check not found'; end if;
  execute n;
end $$;

create or replace function public.hr_actions()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := public.local_today();
  v_prev  date := (date_trunc('month', public.local_today()) - interval '1 month')::date;
begin
  perform public.assert_role(array['super_admin','hr']::public.app_role[]);
  return jsonb_build_object(
    'leave_pending', (select count(*) from public.leave_requests where status = 'pending'),
    'corrections_pending', (select count(*) from public.attendance_regularizations where status = 'pending'),
    'onboarding_tasks', (select count(*) from public.employee_checklist_items c join public.employees e on e.id = c.employee_id
                          where c.kind = 'joining' and c.status = 'pending' and c.responsible ilike '%HR%'
                            and e.status in ('active','on_notice')),
    'documents_to_verify', (select count(*) from public.employee_documents where not verified),
    'appraisal_reviews', (select count(*) from public.kra_reviews where status in ('manager_reviewed','approved')),
    'exit_clearance', (select count(distinct c.employee_id) from public.employee_checklist_items c
                        where c.kind = 'exit' and c.status = 'pending'),
    'probation_due', (select count(*) from public.employees e
                       where e.status = 'active' and public.is_on_probation(e.id) and e.probation_end_date <= v_today + 30),
    'disciplinary_open', (select count(*) from public.disciplinary_records where status = 'open'),
    'payroll_inputs_due', not exists (select 1 from public.payroll_input_submissions
                                       where month = extract(month from v_prev) and year = extract(year from v_prev))
                          and not exists (select 1 from public.payroll_runs
                                           where month = extract(month from v_prev) and year = extract(year from v_prev)
                                             and status in ('approved','paid')),
    'payroll_inputs_month', v_prev,
    'onboarding', jsonb_build_object(
      'not_started', (select count(*) from public.checklist_progress p join public.employees e on e.id = p.employee_id
                       where p.kind = 'joining' and p.completion_pct = 0 and e.status = 'active'),
      'in_progress', (select count(*) from public.checklist_progress p join public.employees e on e.id = p.employee_id
                       where p.kind = 'joining' and p.completion_pct between 1 and 99 and e.status = 'active'),
      'completed', (select count(*) from public.checklist_progress p join public.employees e on e.id = p.employee_id
                     where p.kind = 'joining' and p.completion_pct = 100 and e.status = 'active'),
      'on_probation', (select count(*) from public.employees e where e.status = 'active' and public.is_on_probation(e.id)),
      'confirmed', (select count(*) from public.employees e where e.status = 'active' and e.confirmation_date is not null)));
end;
$$;

-- ---------------------------------------------------------------------
-- 5. HR's manual attendance edits are audited (daily self check-ins are not)
-- ---------------------------------------------------------------------
create trigger audit_manual_attendance after insert or update on public.attendance
  for each row when (new.source = 'manual') execute function public.audit_row_change();

-- ---------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------
grant select, insert, update, delete on public.disciplinary_records to authenticated;
grant select on public.payroll_input_submissions to authenticated;
grant all on public.disciplinary_records, public.payroll_input_submissions to service_role;
revoke all on public.disciplinary_records, public.payroll_input_submissions from anon;
revoke execute on function public.acknowledge_disciplinary(uuid, text), public.kra_start_cycle(int, int, uuid),
  public.payroll_inputs(int, int), public.submit_payroll_inputs(int, int, text), public.hr_actions(),
  public.overview_dashboard() from public, anon;
grant execute on function public.acknowledge_disciplinary(uuid, text), public.kra_start_cycle(int, int, uuid),
  public.payroll_inputs(int, int), public.submit_payroll_inputs(int, int, text), public.hr_actions(),
  public.overview_dashboard() to authenticated, service_role;
