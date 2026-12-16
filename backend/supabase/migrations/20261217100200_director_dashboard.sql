-- =====================================================================
-- BoticX Labs Office CRM — 8: Director dashboard (company overview in one call)
-- =====================================================================
create or replace function public.director_dashboard()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := public.local_today();
  v_m0    date := date_trunc('month', public.local_today())::date;     -- this month
  v_m1    date := (date_trunc('month', public.local_today()) - interval '1 month')::date;
  v_run   public.payroll_runs;
begin
  perform public.assert_role(array['super_admin']::public.app_role[]);

  select * into v_run from public.payroll_runs
   order by (year = extract(year from v_today) and month = extract(month from v_today)) desc, year desc, month desc limit 1;

  return jsonb_build_object(
    'today', v_today,
    'people', jsonb_build_object(
      'headcount', (select count(*) from public.employees where status in ('active','on_notice')),
      'headcount_prev', (select count(*) from public.employees
                          where date_of_joining < v_m0 and (date_of_exit is null or date_of_exit >= v_m0)),
      'joiners_mtd', (select count(*) from public.employees where date_of_joining between v_m0 and v_today),
      'joiners_prev', (select count(*) from public.employees where date_of_joining >= v_m1 and date_of_joining < v_m0),
      'exits_mtd', (select count(*) from public.employees where date_of_exit between v_m0 and v_today),
      'exits_prev', (select count(*) from public.employees where date_of_exit >= v_m1 and date_of_exit < v_m0),
      'on_notice', (select count(*) from public.employees where status = 'on_notice'),
      'on_probation', (select count(*) from public.employees e where e.status = 'active' and public.is_on_probation(e.id))),
    'trend', (select coalesce(jsonb_agg(jsonb_build_object('month_start', m::date, 'label', to_char(m, 'Mon'),
                 'headcount', (select count(*) from public.employees e
                                where e.date_of_joining <= least((m + interval '1 month - 1 day')::date, v_today)
                                  and (e.date_of_exit is null or e.date_of_exit > least((m + interval '1 month - 1 day')::date, v_today))))
                 order by m), '[]')
              from generate_series(v_m0 - interval '5 months', v_m0, interval '1 month') m),
    'by_department', (select coalesce(jsonb_agg(jsonb_build_object('department', x.department, 'count', x.c) order by x.c desc, x.department), '[]')
                        from (select coalesce(d.name, 'Unassigned') department, count(*) c
                                from public.employees e left join public.departments d on d.id = e.department_id
                               where e.status in ('active','on_notice') group by d.name) x),
    'attendance_today', (
      with staff as (
        select e.id from public.employees e
         where e.status in ('active','on_notice') and e.date_of_joining <= v_today
           and public.is_working_day(v_today, e.region_id)),
      lv as (select distinct l.employee_id from public.leave_requests l join staff on staff.id = l.employee_id
              where l.status = 'approved' and v_today between l.start_date and l.end_date),
      att as (select a.* from public.attendance a join staff on staff.id = a.employee_id where a.attendance_date = v_today)
      select jsonb_build_object(
        'expected', (select count(*) from staff),
        'present',  (select count(*) from att where check_in is not null and status = 'present'),
        'half_day', (select count(*) from att where status = 'half_day'),
        'on_leave', (select count(*) from lv),
        'wfh',      (select count(*) from att where is_wfh),
        'late',     (select count(*) from att where is_late),
        'not_checked_in', greatest((select count(*) from staff)
                                   - (select count(*) from att where check_in is not null or status = 'half_day')
                                   - (select count(*) from lv where employee_id not in (select employee_id from att)), 0))),
    'leave_month', (select jsonb_build_object(
        'total', count(*),
        'approved', count(*) filter (where status = 'approved'),
        'pending', count(*) filter (where status = 'pending'),
        'rejected', count(*) filter (where status = 'rejected'),
        'days_approved', coalesce(sum(days) filter (where status = 'approved'), 0))
      from public.leave_requests where start_date >= v_m0 and start_date < (v_m0 + interval '1 month')::date),
    'payroll', case when v_run.id is null then null else jsonb_build_object(
        'id', v_run.id, 'month', v_run.month, 'year', v_run.year, 'status', v_run.status,
        'awaiting_approval', v_run.status = 'draft' and v_run.submitted_at is not null
                             and (v_run.generated_at is null or v_run.submitted_at >= v_run.generated_at),
        'employees', v_run.employee_count, 'gross', v_run.total_gross, 'deductions', v_run.total_deductions,
        'reimbursements', v_run.total_reimbursements, 'net', v_run.total_net, 'employer_cost', v_run.total_employer_cost,
        'avg_gross', case when v_run.employee_count > 0 then round(v_run.total_gross / v_run.employee_count) else 0 end,
        'payment_date', v_run.payment_date) end,
    'upcoming', (select coalesce(jsonb_agg(jsonb_build_object('date', h.holiday_date, 'title', h.name || coalesce(' (' || h.region || ')', ''), 'kind', 'holiday') order by h.holiday_date), '[]')
                   from (select x.holiday_date, x.name, r.name as region from public.holidays x left join public.regions r on r.id = x.region_id
                          where x.holiday_date >= v_today and not x.is_optional order by x.holiday_date limit 4) h)
             || (select coalesce(jsonb_agg(jsonb_build_object('date', c.next_due_date, 'title', c.name, 'kind', 'compliance') order by c.next_due_date), '[]')
                   from (select * from public.compliance_calendar where next_due_date between v_today and v_today + 30
                          order by next_due_date limit 3) c)
             || (select coalesce(jsonb_agg(jsonb_build_object('date', e.probation_end_date, 'title', 'Probation ends: ' || e.full_name, 'kind', 'probation')), '[]')
                   from public.employees e
                  where e.status = 'active' and public.is_on_probation(e.id)
                    and e.probation_end_date between v_today and v_today + 30),
    'activity', (select coalesce(jsonb_agg(x order by x.id desc), '[]') from (
        select a.id, a.created_at, a.action, a.table_name,
               coalesce(a.new_data ->> 'status', a.new_data ->> 'fnf_status') as status,
               actor.full_name as actor_name, subj.full_name as subject_name,
               coalesce(a.new_data ->> 'kind', a.new_data ->> 'separation_type') as detail
          from public.audit_logs a
          left join public.employees actor on actor.user_id = a.actor_id
          left join public.employees subj on subj.id::text = coalesce(a.new_data ->> 'employee_id', a.old_data ->> 'employee_id',
                                                                    case when a.table_name = 'employees' then a.record_id end)
         where a.table_name in ('leave_requests','expense_claims','compensation_requests','payroll_runs','employees',
                                'employee_exits','kra_reviews','policy_documents','attendance_regularizations','comp_off_credits')
           and a.actor_id is not null
         order by a.id desc limit 8) x)
  );
end;
$$;

revoke execute on function public.director_dashboard() from public, anon;
grant execute on function public.director_dashboard() to authenticated, service_role;
