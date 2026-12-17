-- =====================================================================
-- BoticX Labs Office CRM — 11: Recruitment (HR dashboard: open positions + pipeline)
--   Job openings and candidates: applied -> shortlisted -> interview -> offer -> hired / rejected
--   HR can read the audit log ("Recent HR activities -> View all")
-- =====================================================================

create table if not exists public.job_openings (
  id              uuid primary key default gen_random_uuid(),
  title           text not null,
  department_id   uuid references public.departments(id) on delete set null,
  region_id       uuid references public.regions(id) on delete set null,
  employment_type text not null default 'full_time',
  positions       int  not null default 1 check (positions > 0),
  description     text,
  status          text not null default 'open' check (status in ('open','on_hold','closed')),
  created_by      uuid references auth.users(id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.candidates (
  id           uuid primary key default gen_random_uuid(),
  job_id       uuid not null references public.job_openings(id) on delete cascade,
  full_name    text not null,
  email        text,
  phone        text,
  source       text,
  resume_path  text,                     -- 'employee-documents' bucket, folder 'recruitment'
  stage        text not null default 'applied'
               check (stage in ('applied','shortlisted','interview','offer','hired','rejected')),
  interview_at timestamptz,
  notes        text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists candidates_job_idx on public.candidates (job_id);

do $$
declare t text;
begin
  foreach t in array array['job_openings','candidates'] loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
    execute format('create trigger audit_changes after insert or update or delete on public.%I for each row execute function public.audit_row_change()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "hr manages %1$s" on public.%1$I for all to authenticated using (public.is_hr_admin()) with check (public.is_hr_admin())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- HR reads the audit log too
create policy "hr reads audit log" on public.audit_logs for select to authenticated using (public.is_hr_admin());

-- HR actions + recruitment numbers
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
       where public.is_onboarding(e.id)),
    cand as (
      select c.stage from public.candidates c join public.job_openings j on j.id = c.job_id where j.status = 'open')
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
        'on_probation', (select count(*) from public.employees e where e.status = 'active' and public.is_on_probation(e.id))),
      'recruitment', jsonb_build_object(
        'open_positions', (select coalesce(sum(positions), 0) from public.job_openings where status = 'open'),
        'open_jobs',      (select count(*) from public.job_openings where status = 'open'),
        'applications',   (select count(*) from cand),
        'shortlisted',    (select count(*) from cand where stage in ('shortlisted','interview','offer','hired')),
        'interview',      (select count(*) from cand where stage in ('interview','offer','hired')),
        'offer',          (select count(*) from cand where stage in ('offer','hired'))))
  );
end;
$$;
