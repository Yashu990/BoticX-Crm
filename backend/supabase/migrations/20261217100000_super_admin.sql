-- =====================================================================
-- BoticX Labs Office CRM — 6: Super Admin (Director) responsibilities
--   * Deactivate / reactivate a user's login (takes effect immediately)
--   * Payroll: Accounts/HR submit, ONLY the Director approves; payment date + reference recorded
--   * Salary revisions, bonuses and incentives need Director approval
--     (HR/Accounts may only enter an employee's first salary; deductions stay with Accounts)
--   * Company-wide attendance & leave report
--   * Audit trail extended to approvals and master data, readable with names
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Deactivate / reactivate logins
-- ---------------------------------------------------------------------
alter table public.employees add column if not exists login_disabled boolean not null default false;

-- A disabled login loses every role and its employee link at once, even with a still-valid token.
create or replace function public.has_role(_role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = auth.uid() and role = _role)
     and not exists (select 1 from public.employees where user_id = auth.uid() and login_disabled);
$$;

create or replace function public.has_any_role(_roles public.app_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = auth.uid() and role = any (_roles))
     and not exists (select 1 from public.employees where user_id = auth.uid() and login_disabled);
$$;

create or replace function public.current_employee_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.employees where user_id = auth.uid() and not login_disabled;
$$;

create or replace function public.my_roles()
returns setof public.app_role language sql stable security definer set search_path = public as $$
  select role from public.user_roles
   where user_id = auth.uid()
     and not exists (select 1 from public.employees where user_id = auth.uid() and login_disabled);
$$;

create or replace function public.set_login_active(_employee_id uuid, _active boolean)
returns public.employees language plpgsql security definer set search_path = public as $$
declare v_emp public.employees;
begin
  perform public.assert_role(array['super_admin']::public.app_role[]);
  select * into v_emp from public.employees where id = _employee_id for update;
  if not found then raise exception 'Employee not found'; end if;
  if v_emp.user_id is null then raise exception 'This employee has no login yet'; end if;
  if v_emp.user_id = auth.uid() then raise exception 'You cannot deactivate your own login'; end if;

  update auth.users
     set banned_until = case when _active then null else now() + interval '100 years' end,
         updated_at = now()
   where id = v_emp.user_id;
  update public.employees set login_disabled = not _active where id = _employee_id returning * into v_emp;
  return v_emp;
end;
$$;

-- ---------------------------------------------------------------------
-- 2. Payroll: submit (Accounts / HR) -> approve (Director only) -> paid with reference
-- ---------------------------------------------------------------------
alter table public.payroll_runs
  add column if not exists submitted_at      timestamptz,
  add column if not exists submitted_by      uuid references auth.users(id) on delete set null,
  add column if not exists payment_date      date,
  add column if not exists payment_reference text;

create or replace function public.submit_payroll(_run_id uuid)
returns public.payroll_runs language plpgsql security definer set search_path = public as $$
declare v_run public.payroll_runs;
begin
  perform public.assert_role(array['super_admin','hr','accounts']::public.app_role[]);
  update public.payroll_runs
     set submitted_at = now(), submitted_by = auth.uid()
   where id = _run_id and status = 'draft'
  returning * into v_run;
  if not found then raise exception 'Payroll run not found or not in draft'; end if;
  return v_run;
end;
$$;

create or replace function public.approve_payroll(_run_id uuid)
returns public.payroll_runs language plpgsql security definer set search_path = public as $$
declare v_run public.payroll_runs;
begin
  perform public.assert_role(array['super_admin']::public.app_role[]);
  update public.payroll_runs
     set status = 'approved', approved_by = auth.uid(), approved_at = now()
   where id = _run_id and status = 'draft'
  returning * into v_run;
  if not found then raise exception 'Payroll run not found or not in draft'; end if;
  return v_run;
end;
$$;

drop function if exists public.mark_payroll_paid(uuid);
create or replace function public.mark_payroll_paid(_run_id uuid, _payment_date date default null, _reference text default null)
returns public.payroll_runs language plpgsql security definer set search_path = public as $$
declare v_run public.payroll_runs;
begin
  perform public.assert_role(array['super_admin','accounts']::public.app_role[]);
  update public.payroll_runs
     set status = 'paid', paid_at = now(),
         payment_date = coalesce(_payment_date, public.local_today()),
         payment_reference = nullif(trim(_reference), '')
   where id = _run_id and status = 'approved'
  returning * into v_run;
  if not found then raise exception 'Payroll run not found or not approved'; end if;
  update public.expense_claims set status = 'paid', paid_at = now()
   where payroll_run_id = _run_id and status = 'approved';
  return v_run;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Salary revisions, bonuses, incentives: Director approval
-- ---------------------------------------------------------------------
create table if not exists public.compensation_requests (
  id                   uuid primary key default gen_random_uuid(),
  employee_id          uuid not null references public.employees(id) on delete cascade,
  kind                 text not null check (kind in ('salary_revision','bonus','incentive')),
  current_annual_gross numeric(12,2),
  new_annual_gross     numeric(12,2) check (new_annual_gross > 0),
  effective_from       date,
  amount               numeric(12,2) check (amount > 0),
  pay_month            smallint check (pay_month between 1 and 12),
  pay_year             smallint check (pay_year between 2000 and 2100),
  reason               text not null,
  status               public.request_status not null default 'pending',
  requested_by         uuid references public.employees(id) on delete set null,
  requested_by_user    uuid references auth.users(id) on delete set null default auth.uid(),
  reviewed_by          uuid references public.employees(id) on delete set null,
  reviewed_at          timestamptz,
  review_note          text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint compensation_fields check (
    (kind = 'salary_revision' and new_annual_gross is not null and effective_from is not null)
    or (kind <> 'salary_revision' and amount is not null and pay_month is not null and pay_year is not null))
);
create index if not exists compensation_requests_status_idx on public.compensation_requests (status);
create trigger set_updated_at before update on public.compensation_requests
  for each row execute function public.set_updated_at();
alter table public.compensation_requests enable row level security;
create policy "read own requests or as payroll admin" on public.compensation_requests for select to authenticated
  using (public.is_payroll_admin() or requested_by_user = auth.uid());
-- all writes go through request_compensation / review_compensation

-- HR / Accounts / Director for anyone; a manager for their direct reportees.
create or replace function public.request_compensation(
  _employee_id      uuid,
  _kind             text,
  _reason           text,
  _new_annual_gross numeric default null,
  _effective_from   date    default null,
  _amount           numeric default null,
  _pay_month        int     default null,
  _pay_year         int     default null
) returns public.compensation_requests language plpgsql security definer set search_path = public as $$
declare
  v_cur numeric;
  v_row public.compensation_requests;
begin
  if not (public.is_payroll_admin() or public.is_manager_of(_employee_id)) then
    raise exception 'Only HR, Accounts, the Director or the reporting manager can raise this request' using errcode = '42501';
  end if;
  if _employee_id = public.current_employee_id() and not public.has_role('super_admin') then
    raise exception 'You cannot raise a salary or bonus request for yourself';
  end if;
  if coalesce(trim(_reason), '') = '' then raise exception 'Please give a reason'; end if;
  select annual_gross into v_cur from public.salary_structures
   where employee_id = _employee_id order by effective_from desc limit 1;
  if _kind = 'salary_revision' and v_cur is null then
    raise exception 'This employee has no salary yet. Add the starting salary on their Salary tab first.';
  end if;

  insert into public.compensation_requests
    (employee_id, kind, current_annual_gross, new_annual_gross, effective_from, amount, pay_month, pay_year, reason, requested_by)
  values
    (_employee_id, _kind, v_cur,
     case when _kind = 'salary_revision' then _new_annual_gross end,
     case when _kind = 'salary_revision' then _effective_from end,
     case when _kind <> 'salary_revision' then _amount end,
     case when _kind <> 'salary_revision' then _pay_month end,
     case when _kind <> 'salary_revision' then _pay_year end,
     trim(_reason), public.current_employee_id())
  returning * into v_row;
  return v_row;
end;
$$;

-- Director decides. Approval writes the new salary structure, or adds the bonus / incentive to that month's payroll.
create or replace function public.review_compensation(_id uuid, _approve boolean, _note text default null)
returns public.compensation_requests language plpgsql security definer set search_path = public as $$
declare
  v_req  public.compensation_requests;
  v_tpl  public.salary_structures;
  v_run  public.payroll_status;
begin
  perform public.assert_role(array['super_admin']::public.app_role[]);
  select * into v_req from public.compensation_requests where id = _id for update;
  if not found then raise exception 'Request not found'; end if;
  if v_req.status <> 'pending' then raise exception 'This request is already %', v_req.status; end if;

  if _approve then
    if v_req.kind = 'salary_revision' then
      select * into v_tpl from public.salary_structures
       where employee_id = v_req.employee_id order by effective_from desc limit 1;
      insert into public.salary_structures
        (employee_id, effective_from, annual_gross, auto_split, pf_applicable, esi_applicable, pt_applicable, tds_monthly, notes)
      values
        (v_req.employee_id, v_req.effective_from, v_req.new_annual_gross, true,
         coalesce(v_tpl.pf_applicable, true), coalesce(v_tpl.esi_applicable, true), coalesce(v_tpl.pt_applicable, true),
         coalesce(v_tpl.tds_monthly, 0), 'Approved revision: ' || v_req.reason)
      on conflict (employee_id, effective_from) do update
        set annual_gross = excluded.annual_gross, auto_split = true, notes = excluded.notes;
    else
      select status into v_run from public.payroll_runs where month = v_req.pay_month and year = v_req.pay_year;
      if v_run in ('approved','paid') then
        raise exception 'Payroll for %/% is already %. Ask for a later month.', v_req.pay_month, v_req.pay_year, v_run;
      end if;
      insert into public.payroll_adjustments (employee_id, month, year, type, label, amount)
      values (v_req.employee_id, v_req.pay_month, v_req.pay_year, 'earning',
              initcap(v_req.kind) || ': ' || left(v_req.reason, 80), v_req.amount);
    end if;
  end if;

  update public.compensation_requests
     set status = case when _approve then 'approved' else 'rejected' end::public.request_status,
         reviewed_by = public.current_employee_id(), reviewed_at = now(), review_note = _note
   where id = _id
  returning * into v_req;
  return v_req;
end;
$$;

-- Salary structures: HR/Accounts may enter (and correct) an employee's FIRST salary only.
create or replace function public.salary_structure_count(_employee_id uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.salary_structures where employee_id = _employee_id;
$$;

drop policy if exists "payroll admin manages salary" on public.salary_structures;
create policy "director manages salary" on public.salary_structures for all to authenticated
  using (public.has_role('super_admin')) with check (public.has_role('super_admin'));
create policy "payroll admin adds first salary" on public.salary_structures for insert to authenticated
  with check (public.is_payroll_admin() and public.salary_structure_count(employee_id) = 0);
create policy "payroll admin corrects first salary" on public.salary_structures for update to authenticated
  using (public.is_payroll_admin() and public.salary_structure_count(employee_id) = 1)
  with check (public.is_payroll_admin() and public.salary_structure_count(employee_id) = 1);

-- One-off pay items: deductions (advance recovery etc.) by HR/Accounts; earnings only by the Director
-- (or through an approved bonus / incentive request).
drop policy if exists "payroll admin manages adjustments" on public.payroll_adjustments;
create policy "payroll admin reads adjustments" on public.payroll_adjustments for select to authenticated
  using (public.is_payroll_admin());
create policy "payroll admin manages deductions" on public.payroll_adjustments for all to authenticated
  using (public.is_payroll_admin() and (type = 'deduction' or public.has_role('super_admin')))
  with check (public.is_payroll_admin() and (type = 'deduction' or public.has_role('super_admin')));

-- ---------------------------------------------------------------------
-- 4. Company-wide attendance & leave report
-- ---------------------------------------------------------------------
create or replace function public.attendance_report(_from date, _to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  perform public.assert_role(array['super_admin','hr','accounts']::public.app_role[]);
  if _to < _from then raise exception 'To date is before From date'; end if;
  if _to - _from > 370 then raise exception 'Choose a range of one year or less'; end if;

  select coalesce(jsonb_agg(row_to_json(t) order by t.emp_code), '[]') into v
  from (
    select e.id as employee_id, e.emp_code, e.full_name, d.name as department, r.name as region,
           w.working_days,
           coalesce(a.present, 0)  as present,
           coalesce(a.half_day, 0) as half_day,
           coalesce(a.absent, 0)   as absent,
           coalesce(a.wfh, 0)      as wfh,
           coalesce(a.late, 0)     as late_marks,
           coalesce(l.paid_leave, 0)   as paid_leave,
           coalesce(l.unpaid_leave, 0) as unpaid_leave,
           coalesce(l.by_type, '{}'::jsonb) as leave_by_type,
           (select count(*) from generate_series(w.f, least(w.t, public.local_today(e.region_id) - 1), interval '1 day') g(dd)
             where public.is_working_day(g.dd::date, e.region_id)
               and not exists (select 1 from public.attendance x where x.employee_id = e.id and x.attendance_date = g.dd::date)
               and not exists (select 1 from public.leave_requests lr where lr.employee_id = e.id and lr.status = 'approved'
                                and g.dd::date between lr.start_date and lr.end_date)) as unmarked
    from public.employees e
    join public.regions r on r.id = e.region_id
    left join public.departments d on d.id = e.department_id
    cross join lateral (
      select greatest(_from, e.date_of_joining) as f, least(_to, coalesce(e.date_of_exit, _to)) as t
    ) w0
    cross join lateral (
      select w0.f, w0.t, public.count_working_days(w0.f, w0.t, e.region_id) as working_days
    ) w
    left join lateral (
      select count(*) filter (where status = 'present') as present,
             count(*) filter (where status = 'half_day') as half_day,
             count(*) filter (where status = 'absent') as absent,
             count(*) filter (where is_wfh) as wfh,
             count(*) filter (where is_late) as late
        from public.attendance where employee_id = e.id and attendance_date between w.f and w.t
    ) a on true
    left join lateral (
      select sum(x.days) filter (where x.is_paid) as paid_leave,
             sum(x.days) filter (where not x.is_paid) as unpaid_leave,
             jsonb_object_agg(x.code, x.days) as by_type
        from (select t.code, t.is_paid,
                     sum(case when lr.is_half_day then 0.5
                              when t.counts_calendar_days then least(lr.end_date, w.t) - greatest(lr.start_date, w.f) + 1
                              else public.count_working_days(greatest(lr.start_date, w.f), least(lr.end_date, w.t), e.region_id) end) as days
                from public.leave_requests lr join public.leave_types t on t.id = lr.leave_type_id
               where lr.employee_id = e.id and lr.status = 'approved'
                 and lr.start_date <= w.t and lr.end_date >= w.f
               group by t.code, t.is_paid) x
    ) l on true
    where e.date_of_joining <= _to
      and (e.date_of_exit is null or e.date_of_exit >= _from)
      and w.f <= w.t
  ) t;
  return v;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Audit trail: approvals and master data too; readable with names
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'leave_requests','comp_off_credits','attendance_regularizations','expense_claims','compensation_requests',
    'departments','designations','holidays','leave_types','assets','insurance_policies','issued_letters',
    'announcements','employee_documents','employee_checklist_items','pips'
  ] loop
    if not exists (select 1 from pg_trigger where tgname = 'audit_changes' and tgrelid = ('public.' || t)::regclass) then
      execute format(
        'create trigger audit_changes after insert or update or delete on public.%I
           for each row execute function public.audit_row_change()', t);
    end if;
  end loop;
end $$;

create or replace view public.audit_log_view with (security_invoker = true) as
select a.id, a.created_at, a.action, a.table_name, a.record_id, a.actor_id,
       actor.full_name as actor_name, actor.emp_code as actor_code,
       subj.full_name  as subject_name,
       a.old_data, a.new_data
from public.audit_logs a
left join public.employees actor on actor.user_id = a.actor_id
left join public.employees subj
       on subj.id::text = coalesce(a.new_data ->> 'employee_id', a.old_data ->> 'employee_id',
                                   case when a.table_name = 'employees' then a.record_id end);

-- ---------------------------------------------------------------------
-- Grants for the new objects
-- ---------------------------------------------------------------------
revoke all on public.compensation_requests, public.audit_log_view from anon;
grant select on public.compensation_requests, public.audit_log_view to authenticated;
revoke execute on function public.set_login_active(uuid, boolean), public.submit_payroll(uuid),
  public.mark_payroll_paid(uuid, date, text), public.request_compensation(uuid, text, text, numeric, date, numeric, int, int),
  public.review_compensation(uuid, boolean, text), public.salary_structure_count(uuid), public.attendance_report(date, date)
  from public, anon;
grant execute on function public.set_login_active(uuid, boolean), public.submit_payroll(uuid),
  public.mark_payroll_paid(uuid, date, text), public.request_compensation(uuid, text, text, numeric, date, numeric, int, int),
  public.review_compensation(uuid, boolean, text), public.salary_structure_count(uuid), public.attendance_report(date, date)
  to authenticated, service_role;
