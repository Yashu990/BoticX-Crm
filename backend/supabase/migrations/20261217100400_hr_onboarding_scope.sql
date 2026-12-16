-- =====================================================================
-- BoticX Labs Office CRM — 10: onboarding counts only cover people who are onboarding
--   "Onboarding" = active employees not yet confirmed, or who joined / were confirmed in the
--   last 90 days. Pipeline stages are exclusive: each person sits in exactly one.
-- =====================================================================

create or replace function public.is_onboarding(_employee_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select e.status = 'active'
         and (e.confirmation_date is null
              or e.date_of_joining   >= public.local_today(e.region_id) - 90
              or e.confirmation_date >= public.local_today(e.region_id) - 90)
  from public.employees e where e.id = _employee_id;
$$;

create or replace function public.hr_actions()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := public.local_today();
  v_prev  date := (date_trunc('month', public.local_today()) - interval '1 month')::date;
begin
  perform public.assert_role(array['super_admin','hr']::public.app_role[]);
  return (
    with ob as (
      select e.id, e.confirmation_date,
             coalesce((select p.completion_pct from public.checklist_progress p
                        where p.employee_id = e.id and p.kind = 'joining'), 0) as pct
        from public.employees e
       where public.is_onboarding(e.id))
    select jsonb_build_object(
      'leave_pending', (select count(*) from public.leave_requests where status = 'pending'),
      'corrections_pending', (select count(*) from public.attendance_regularizations where status = 'pending'),
      'onboarding_tasks', (select count(*) from public.employee_checklist_items c join ob on ob.id = c.employee_id
                            where c.kind = 'joining' and c.status = 'pending' and c.responsible ilike '%HR%'),
      'documents_to_verify', (select count(*) from public.employee_documents where not verified),
      'appraisal_reviews', (select count(*) from public.kra_reviews where status in ('manager_reviewed','approved')),
      'exit_clearance', (select count(distinct c.employee_id) from public.employee_checklist_items c
                          where c.kind = 'exit' and c.status = 'pending'),
      'probation_due', (select count(*) from public.employees e
                         where e.status = 'active' and public.is_on_probation(e.id)
                           and coalesce(e.probation_end_date,
                                        (e.date_of_joining + make_interval(months => (public.settings()).probation_months))::date)
                               <= v_today + 30),
      'disciplinary_open', (select count(*) from public.disciplinary_records where status = 'open'),
      'payroll_inputs_due', not exists (select 1 from public.payroll_input_submissions
                                         where month = extract(month from v_prev) and year = extract(year from v_prev))
                            and not exists (select 1 from public.payroll_runs
                                             where month = extract(month from v_prev) and year = extract(year from v_prev)
                                               and status in ('approved','paid')),
      'payroll_inputs_month', v_prev,
      'onboarding', jsonb_build_object(
        'not_started', (select count(*) from ob where confirmation_date is null and pct = 0),
        'in_progress', (select count(*) from ob where confirmation_date is null and pct between 1 and 99),
        'completed',   (select count(*) from ob where confirmation_date is null and pct >= 100),
        'confirmed',   (select count(*) from ob where confirmation_date is not null),
        'on_probation', (select count(*) from public.employees e where e.status = 'active' and public.is_on_probation(e.id))))
  );
end;
$$;

revoke execute on function public.is_onboarding(uuid) from public, anon;
grant execute on function public.is_onboarding(uuid) to authenticated, service_role;
