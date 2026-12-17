-- =====================================================================
-- BoticX Labs Office CRM — 12: HR screens (master UI)
--   * Company documents (HR's "Company Docs" tab)
--   * Payroll preparation shows each employee's monthly gross and pending salary requests
-- =====================================================================

create table if not exists public.company_documents (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  category    text not null default 'other',
  file_path   text not null,               -- 'employee-documents' bucket, folder 'company'
  uploaded_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
alter table public.company_documents enable row level security;
create policy "hr manages company documents" on public.company_documents for all to authenticated
  using (public.is_hr_admin()) with check (public.is_hr_admin());
create trigger audit_changes after insert or update or delete on public.company_documents
  for each row execute function public.audit_row_change();
grant select, insert, update, delete on public.company_documents to authenticated;
grant all on public.company_documents to service_role;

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
           'monthly_gross', (select round(ss.annual_gross / 12, 2) from public.salary_structures ss
                              where ss.employee_id = e.id and ss.effective_from <= v_to
                              order by ss.effective_from desc limit 1),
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
    'pending_compensation', (select count(*) from public.compensation_requests where status = 'pending'),
    'payroll_status', (select status from public.payroll_runs where month = _month and year = _year));
end;
$$;
