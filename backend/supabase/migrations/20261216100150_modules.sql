-- =====================================================================
-- BoticX Labs Office CRM — 3/5 Modules: KRA, checklists, exit & FnF,
-- letters, policies, compliance, insurance, dashboards.
-- =====================================================================

-- ---------------------------------------------------------------------
-- KRA / Performance
-- Workflow: draft -> active (agreed) -> self_assessed -> manager_reviewed
--           -> hr_reviewed -> approved (director) -> closed (feedback shared)
-- ---------------------------------------------------------------------
create or replace function public.kra_rating_for(_score numeric)
returns text language sql stable security definer set search_path = public as $$
  select rating from public.kra_rating_bands where min_score <= _score order by min_score desc limit 1;
$$;

-- Live score: sum(min(actual / target, cap) x weightage)
create or replace function public.kra_score(_review_id uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select round(coalesce(sum(least(coalesce(i.actual, 0) / i.target * 100,
                                  (select kra_score_cap from public.company_settings where id = 1))
                            * i.weightage / 100), 0), 2)
  from public.kra_items i where i.review_id = _review_id;
$$;

create or replace function public._kra_can_manage(_review public.kra_reviews)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_hr_admin() or public.is_manager_of(_review.employee_id);
$$;

create or replace function public._kra_validate(_review_id uuid)
returns void language plpgsql stable security definer set search_path = public as $$
declare
  s public.company_settings := public.settings();
  n int; total numeric; bad int;
begin
  select count(*), coalesce(sum(weightage), 0),
         count(*) filter (where weightage < s.kra_min_weight or weightage > s.kra_max_weight)
    into n, total, bad
    from public.kra_items where review_id = _review_id;
  if n < s.kra_min_items or n > s.kra_max_items then
    raise exception 'Each review needs % to % KRAs (currently %)', s.kra_min_items, s.kra_max_items, n;
  end if;
  if bad > 0 then
    raise exception '%', format('Each KRA must carry between %s%% and %s%% weightage', s.kra_min_weight, s.kra_max_weight);
  end if;
  if total <> 100 then
    raise exception '%', format('Total weightage must be exactly 100%% (currently %s%%)', total);
  end if;
end;
$$;

create or replace function public.kra_create_review(_employee_id uuid, _year int, _quarter int)
returns public.kra_reviews language plpgsql security definer set search_path = public as $$
declare v_row public.kra_reviews;
begin
  if not (public.is_hr_admin() or public.is_manager_of(_employee_id)) then
    raise exception 'Only the reporting manager or HR can set KRAs' using errcode = '42501';
  end if;
  insert into public.kra_reviews (employee_id, year, quarter)
  values (_employee_id, _year, _quarter)
  returning * into v_row;
  return v_row;
end;
$$;

-- Replace all KRAs of a draft review: [{title, kpi, weightage, target}]
create or replace function public.kra_save_items(_review_id uuid, _items jsonb)
returns setof public.kra_items language plpgsql security definer set search_path = public as $$
declare v_rev public.kra_reviews;
begin
  select * into v_rev from public.kra_reviews where id = _review_id for update;
  if not found then raise exception 'Review not found'; end if;
  if not public._kra_can_manage(v_rev) then raise exception 'Permission denied' using errcode = '42501'; end if;
  if v_rev.status <> 'draft' then raise exception 'KRAs can only be changed while the review is in draft'; end if;

  delete from public.kra_items where review_id = _review_id;
  insert into public.kra_items (review_id, title, kpi, weightage, target, sort_order)
  select _review_id, x ->> 'title', x ->> 'kpi', (x ->> 'weightage')::numeric, (x ->> 'target')::numeric, ord
  from jsonb_array_elements(_items) with ordinality as t(x, ord);

  return query select * from public.kra_items where review_id = _review_id order by sort_order;
end;
$$;

-- Agreement (employee or manager/HR) -> active
create or replace function public.kra_agree(_review_id uuid)
returns public.kra_reviews language plpgsql security definer set search_path = public as $$
declare v_rev public.kra_reviews;
begin
  select * into v_rev from public.kra_reviews where id = _review_id for update;
  if not found then raise exception 'Review not found'; end if;
  if not (public._kra_can_manage(v_rev) or v_rev.employee_id = public.current_employee_id()) then
    raise exception 'Permission denied' using errcode = '42501';
  end if;
  if v_rev.status <> 'draft' then raise exception 'Review is already %', v_rev.status; end if;
  perform public._kra_validate(_review_id);
  update public.kra_reviews set status = 'active', agreed_at = now() where id = _review_id returning * into v_rev;
  return v_rev;
end;
$$;

-- Employee self-assessment: [{id, actual, proof}]; _submit moves to self_assessed
create or replace function public.kra_self_assess(_review_id uuid, _actuals jsonb, _comment text default null, _submit boolean default false)
returns public.kra_reviews language plpgsql security definer set search_path = public as $$
declare v_rev public.kra_reviews;
begin
  select * into v_rev from public.kra_reviews where id = _review_id for update;
  if not found then raise exception 'Review not found'; end if;
  if v_rev.employee_id is distinct from public.current_employee_id() then
    raise exception 'Only the employee can submit the self-assessment' using errcode = '42501';
  end if;
  if v_rev.status <> 'active' then raise exception 'Self-assessment is not open (review is %)', v_rev.status; end if;

  update public.kra_items i
     set actual = coalesce((x ->> 'actual')::numeric, i.actual),
         proof  = coalesce(x ->> 'proof', i.proof)
    from jsonb_array_elements(_actuals) x
   where i.review_id = _review_id and i.id = (x ->> 'id')::uuid;

  if _submit and exists (select 1 from public.kra_items where review_id = _review_id and actual is null) then
    raise exception 'Enter the actual achievement for every KRA before submitting';
  end if;

  update public.kra_reviews
     set employee_comment = coalesce(_comment, employee_comment),
         status = case when _submit then 'self_assessed' else status end,
         self_assessed_at = case when _submit then now() else self_assessed_at end
   where id = _review_id
  returning * into v_rev;
  return v_rev;
end;
$$;

-- Manager verification: [{id, actual, manager_remarks}]
create or replace function public.kra_manager_review(_review_id uuid, _items jsonb, _remarks text default null)
returns public.kra_reviews language plpgsql security definer set search_path = public as $$
declare v_rev public.kra_reviews;
begin
  select * into v_rev from public.kra_reviews where id = _review_id for update;
  if not found then raise exception 'Review not found'; end if;
  if not public._kra_can_manage(v_rev) then raise exception 'Permission denied' using errcode = '42501'; end if;
  if v_rev.employee_id = public.current_employee_id() and not public.has_role('super_admin') then
    raise exception 'You cannot review your own KRAs';
  end if;
  if v_rev.status not in ('active','self_assessed') then raise exception 'Review is %', v_rev.status; end if;

  update public.kra_items i
     set actual          = coalesce((x ->> 'actual')::numeric, i.actual),
         manager_remarks = coalesce(x ->> 'manager_remarks', i.manager_remarks)
    from jsonb_array_elements(coalesce(_items, '[]')) x
   where i.review_id = _review_id and i.id = (x ->> 'id')::uuid;

  if exists (select 1 from public.kra_items where review_id = _review_id and actual is null) then
    raise exception 'Every KRA needs an actual achievement before the manager review';
  end if;

  update public.kra_reviews
     set status = 'manager_reviewed', manager_remarks = coalesce(_remarks, manager_remarks),
         manager_reviewed_at = now(), final_score = public.kra_score(_review_id)
   where id = _review_id
  returning * into v_rev;
  return v_rev;
end;
$$;

create or replace function public.kra_hr_review(_review_id uuid, _remarks text default null)
returns public.kra_reviews language plpgsql security definer set search_path = public as $$
declare v_rev public.kra_reviews;
begin
  perform public.assert_role(array['super_admin','hr']::public.app_role[]);
  select * into v_rev from public.kra_reviews where id = _review_id for update;
  if not found then raise exception 'Review not found'; end if;
  if v_rev.status <> 'manager_reviewed' then raise exception 'Review must be manager-reviewed first (is %)', v_rev.status; end if;
  perform public._kra_validate(_review_id);
  update public.kra_reviews
     set status = 'hr_reviewed', hr_remarks = coalesce(_remarks, hr_remarks), hr_reviewed_at = now(),
         final_score = public.kra_score(_review_id)
   where id = _review_id
  returning * into v_rev;
  return v_rev;
end;
$$;

-- Director moderation (super admin): freezes score & rating; starts a PIP if the band requires one.
create or replace function public.kra_approve(_review_id uuid, _remarks text default null)
returns public.kra_reviews language plpgsql security definer set search_path = public as $$
declare
  v_rev   public.kra_reviews;
  v_score numeric;
  v_band  public.kra_rating_bands;
  v_today date;
begin
  perform public.assert_role(array['super_admin']::public.app_role[]);
  select * into v_rev from public.kra_reviews where id = _review_id for update;
  if not found then raise exception 'Review not found'; end if;
  if v_rev.status <> 'hr_reviewed' then raise exception 'Review must be HR-reviewed first (is %)', v_rev.status; end if;

  v_score := public.kra_score(_review_id);
  select * into v_band from public.kra_rating_bands where min_score <= v_score order by min_score desc limit 1;
  v_today := public.local_today(public.employee_region_id(v_rev.employee_id));

  update public.kra_reviews
     set status = 'approved', final_score = v_score, rating = v_band.rating,
         director_remarks = coalesce(_remarks, director_remarks), approved_at = now(), approved_by = auth.uid()
   where id = _review_id
  returning * into v_rev;

  if v_band.triggers_pip and not exists (select 1 from public.pips where kra_review_id = _review_id) then
    insert into public.pips (employee_id, kra_review_id, start_date, end_date, goals)
    values (v_rev.employee_id, _review_id, v_today, v_today + 60,
            format('Final KRA score %s%% for Q%s %s. Set clear targets and review fortnightly.', v_score, v_rev.quarter, v_rev.year));
  end if;
  return v_rev;
end;
$$;

-- Feedback shared -> closed
create or replace function public.kra_close(_review_id uuid, _improvement_points text default null)
returns public.kra_reviews language plpgsql security definer set search_path = public as $$
declare v_rev public.kra_reviews;
begin
  select * into v_rev from public.kra_reviews where id = _review_id for update;
  if not found then raise exception 'Review not found'; end if;
  if not public._kra_can_manage(v_rev) then raise exception 'Permission denied' using errcode = '42501'; end if;
  if v_rev.status <> 'approved' then raise exception 'Review must be approved first (is %)', v_rev.status; end if;
  update public.kra_reviews
     set status = 'closed', improvement_points = coalesce(_improvement_points, improvement_points), closed_at = now()
   where id = _review_id
  returning * into v_rev;
  return v_rev;
end;
$$;

-- HR / super admin: send a review back to an earlier stage
create or replace function public.kra_send_back(_review_id uuid, _to public.kra_status, _note text default null)
returns public.kra_reviews language plpgsql security definer set search_path = public as $$
declare v_rev public.kra_reviews;
begin
  perform public.assert_role(array['super_admin','hr']::public.app_role[]);
  if _to not in ('draft','active','self_assessed','manager_reviewed') then
    raise exception 'Can only send back to draft, active, self_assessed or manager_reviewed';
  end if;
  update public.kra_reviews
     set status = _to, hr_remarks = coalesce(_note, hr_remarks), rating = null,
         approved_at = null, approved_by = null
   where id = _review_id and status not in ('closed')
  returning * into v_rev;
  if not found then raise exception 'Review not found or already closed'; end if;
  return v_rev;
end;
$$;

create view public.kra_review_scores with (security_invoker = true) as
select r.id as review_id, r.employee_id, r.year, r.quarter, r.status,
       e.full_name, e.emp_code,
       (select count(*) from public.kra_items i where i.review_id = r.id)              as kra_count,
       (select coalesce(sum(weightage), 0) from public.kra_items i where i.review_id = r.id) as total_weightage,
       coalesce(r.final_score, public.kra_score(r.id))                                 as score,
       coalesce(r.rating, public.kra_rating_for(coalesce(r.final_score, public.kra_score(r.id)))) as rating
from public.kra_reviews r
join public.employees e on e.id = r.employee_id;

-- Annual rating = average of the approved quarterly scores
create view public.kra_annual_scores with (security_invoker = true) as
select r.employee_id, r.year,
       count(*) as quarters,
       round(avg(r.final_score), 2) as annual_score,
       public.kra_rating_for(round(avg(r.final_score), 2)) as annual_rating
from public.kra_reviews r
where r.status in ('approved','closed')
group by r.employee_id, r.year;

-- ---------------------------------------------------------------------
-- Checklists (joining / exit)
-- ---------------------------------------------------------------------
create or replace function public.update_checklist_item(
  _item_id uuid, _status public.checklist_status, _remarks text default null
) returns public.employee_checklist_items language plpgsql security definer set search_path = public as $$
declare v_item public.employee_checklist_items;
begin
  select * into v_item from public.employee_checklist_items where id = _item_id for update;
  if not found then raise exception 'Checklist item not found'; end if;
  if not (
       public.is_hr_admin()
    or (v_item.responsible ilike '%accounts%' and public.has_role('accounts'))
    or (v_item.responsible ilike '%manager%' and public.is_manager_of(v_item.employee_id))
    or (v_item.responsible = 'Employee' and v_item.employee_id = public.current_employee_id())
  ) then
    raise exception 'You are not responsible for this checklist item' using errcode = '42501';
  end if;
  update public.employee_checklist_items
     set status = _status, remarks = coalesce(_remarks, remarks),
         done_by = case when _status = 'pending' then null else auth.uid() end,
         done_at = case when _status = 'pending' then null else now() end
   where id = _item_id
  returning * into v_item;
  return v_item;
end;
$$;

create view public.checklist_progress with (security_invoker = true) as
select c.employee_id, c.kind,
       count(*)                                          as total_items,
       count(*) filter (where c.status <> 'pending')     as completed_items,
       round(100.0 * count(*) filter (where c.status <> 'pending') / nullif(count(*), 0)) as completion_pct
from public.employee_checklist_items c
group by c.employee_id, c.kind;

-- ---------------------------------------------------------------------
-- Exit & Full-and-Final
-- ---------------------------------------------------------------------
create or replace function public.initiate_exit(
  _employee_id      uuid,
  _separation_type  public.separation_type,
  _resignation_date date,
  _last_working_day date default null,
  _reason           text default null
) returns public.employee_exits language plpgsql security definer set search_path = public as $$
declare
  s      public.company_settings := public.settings();
  v_emp  public.employees;
  v_days int;
  v_lwd  date;
  v_row  public.employee_exits;
begin
  perform public.assert_role(array['super_admin','hr']::public.app_role[]);
  select * into v_emp from public.employees where id = _employee_id for update;
  if not found then raise exception 'Employee not found'; end if;

  v_days := case when public.is_on_probation(_employee_id) then s.notice_days_probation else s.notice_days_confirmed end;
  v_lwd  := coalesce(_last_working_day, _resignation_date + v_days);

  insert into public.employee_exits
    (employee_id, separation_type, resignation_date, last_working_day, notice_period_days, reason, fnf_due_date)
  values
    (_employee_id, _separation_type, _resignation_date, v_lwd, v_days, _reason, v_lwd + s.fnf_days)
  returning * into v_row;

  update public.employees
     set status = case when _separation_type = 'absconding' then 'absconding' else 'on_notice' end::public.employment_status,
         date_of_exit = v_lwd
   where id = _employee_id;

  perform public._create_checklist(_employee_id, 'exit');
  return v_row;
end;
$$;

-- Keep the employee's exit date and FnF due date in step with LWD changes
create or replace function public.sync_exit_dates()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.last_working_day is distinct from old.last_working_day then
    new.fnf_due_date := new.last_working_day + (select fnf_days from public.company_settings where id = 1);
    update public.employees set date_of_exit = new.last_working_day where id = new.employee_id;
  end if;
  return new;
end;
$$;
create trigger sync_exit_dates before update of last_working_day on public.employee_exits
  for each row execute function public.sync_exit_dates();

-- Net FnF = unpaid salary + EL encashment (Basic / 26 x days) + other payables (approved claims)
--           - notice shortfall (Gross / days in month x days) - other recoveries (unreturned assets)
create or replace function public.calculate_fnf(_exit_id uuid)
returns public.employee_exits language plpgsql security definer set search_path = public as $$
declare
  s        public.company_settings := public.settings();
  x        public.employee_exits;
  ss       public.salary_structures;
  v_emp    public.employees;
  v_mstart date;
  v_dim    numeric;
  v_days   numeric := 0;
  v_lwp    numeric := 0;
  v_el     numeric := 0;
  v_claims numeric := 0;
  v_assets numeric := 0;
  v_asset_list jsonb;
begin
  perform public.assert_role(array['super_admin','hr','accounts']::public.app_role[]);
  select * into x from public.employee_exits where id = _exit_id for update;
  if not found then raise exception 'Exit record not found'; end if;
  if x.fnf_status in ('approved','paid') then raise exception 'FnF is already %', x.fnf_status; end if;
  select * into v_emp from public.employees where id = x.employee_id;

  select * into ss from public.salary_structures
   where employee_id = x.employee_id and effective_from <= x.last_working_day
   order by effective_from desc limit 1;
  if not found then raise exception 'No salary structure for this employee'; end if;

  v_mstart := greatest(date_trunc('month', x.last_working_day)::date, v_emp.date_of_joining);
  v_dim    := extract(day from (date_trunc('month', x.last_working_day) + interval '1 month - 1 day'));

  -- Salary for the last month, unless that month's payroll already includes the employee
  if not exists (select 1 from public.payslips p join public.payroll_runs r on r.id = p.payroll_run_id
                  where p.employee_id = x.employee_id
                    and p.month = extract(month from x.last_working_day) and p.year = extract(year from x.last_working_day)
                    and r.status in ('approved','paid')) then
    select coalesce(sum(case when l.is_half_day then 0.5
                             else public.count_working_days(greatest(l.start_date, v_mstart), least(l.end_date, x.last_working_day), v_emp.region_id) end), 0)
      into v_lwp
      from public.leave_requests l join public.leave_types t on t.id = l.leave_type_id
     where l.employee_id = x.employee_id and l.status = 'approved' and not t.is_paid
       and l.start_date <= x.last_working_day and l.end_date >= v_mstart;
    v_days := greatest((x.last_working_day - v_mstart) + 1 - v_lwp, 0);
  end if;

  select coalesce(sum(public.leave_usable(x.employee_id, t.id, extract(year from x.last_working_day)::int)), 0)
    into v_el
    from public.leave_types t where t.encashable_at_exit;
  v_el := greatest(v_el, 0);

  select coalesce(sum(approved_amount), 0) into v_claims from public.expense_claims
   where employee_id = x.employee_id and status = 'approved' and payroll_run_id is null;

  select coalesce(sum(coalesce(purchase_cost, 0)), 0),
         coalesce(jsonb_agg(jsonb_build_object('asset_tag', asset_tag, 'type', asset_type, 'status', status, 'cost', purchase_cost)), '[]')
    into v_assets, v_asset_list
    from public.assets
   where assigned_to = x.employee_id and status in ('issued','lost','damaged');

  update public.employee_exits
     set salary_days_payable = v_days,
         monthly_gross       = ss.gross_monthly,
         salary_payable      = round(ss.gross_monthly / v_dim * v_days),
         el_balance_days     = v_el,
         leave_encashment    = round(ss.basic / s.leave_encashment_divisor * v_el),
         notice_recovery     = case when x.shortfall_waived then 0
                                    else round(ss.gross_monthly / v_dim * x.notice_shortfall_days) end,
         other_payables      = v_claims,
         other_recoveries    = v_assets,
         fnf_breakdown       = jsonb_build_object(
                                 'last_month_start', v_mstart, 'days_in_month', v_dim, 'lop_days', v_lwp,
                                 'basic', ss.basic, 'encashment_divisor', s.leave_encashment_divisor,
                                 'pending_claims', v_claims, 'unreturned_assets', v_asset_list,
                                 'calculated_at', now()),
         fnf_status          = 'calculated'
   where id = _exit_id
  returning * into x;
  return x;
end;
$$;

create or replace function public.approve_fnf(_exit_id uuid)
returns public.employee_exits language plpgsql security definer set search_path = public as $$
declare x public.employee_exits;
begin
  perform public.assert_role(array['super_admin','accounts']::public.app_role[]);
  select * into x from public.employee_exits where id = _exit_id for update;
  if not found then raise exception 'Exit record not found'; end if;
  if x.fnf_status <> 'calculated' then raise exception 'Calculate the FnF first (status is %)', x.fnf_status; end if;
  if exists (select 1 from public.employee_checklist_items
              where employee_id = x.employee_id and kind = 'exit' and status = 'pending'
                and item_key not in ('relieving_letter','pf_transfer')) then
    raise exception 'Complete the exit checklist (clearances) before approving the FnF';
  end if;
  update public.employee_exits set fnf_status = 'approved' where id = _exit_id returning * into x;
  return x;
end;
$$;

create or replace function public.mark_fnf_paid(_exit_id uuid, _paid_on date default null)
returns public.employee_exits language plpgsql security definer set search_path = public as $$
declare x public.employee_exits;
begin
  perform public.assert_role(array['super_admin','accounts']::public.app_role[]);
  update public.employee_exits
     set fnf_status = 'paid', fnf_paid_on = coalesce(_paid_on, public.local_today())
   where id = _exit_id and fnf_status = 'approved'
  returning * into x;
  if not found then raise exception 'FnF not found or not approved'; end if;
  update public.expense_claims set status = 'paid', paid_at = now()
   where employee_id = x.employee_id and status = 'approved' and payroll_run_id is null;
  update public.employees
     set status = case when status = 'absconding' then 'absconding' else 'exited' end::public.employment_status
   where id = x.employee_id;
  return x;
end;
$$;

-- ---------------------------------------------------------------------
-- Letters ({{placeholders}} filled from employee, salary and company data)
-- ---------------------------------------------------------------------
create or replace function public.render_letter(
  _code text, _employee_id uuid, _letter_date date default null, _extra jsonb default '{}'
) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s     public.company_settings := public.settings();
  t     public.letter_templates;
  e     record;
  ss    public.salary_structures;
  v_ctc numeric;
  vars  jsonb;
  k     text;
  v     text;
  v_body text;
  v_subject text;
  fmt   text := 'FMDD FMMonth YYYY';
begin
  perform public.assert_role(array['super_admin','hr']::public.app_role[]);
  select * into t from public.letter_templates where code = _code;
  if not found then raise exception 'Letter template % not found', _code; end if;

  select emp.*, d.name as department_name, g.title as designation_title,
         m.full_name as manager_name, r.office_start_time, r.office_end_time, r.weekly_offs, r.currency,
         x.last_working_day
    into e
    from public.employees emp
    join public.regions r on r.id = emp.region_id
    left join public.departments d  on d.id = emp.department_id
    left join public.designations g on g.id = emp.designation_id
    left join public.employees m    on m.id = emp.reporting_manager_id
    left join public.employee_exits x on x.employee_id = emp.id
   where emp.id = _employee_id;
  if not found then raise exception 'Employee not found'; end if;

  select * into ss from public.salary_structures where employee_id = _employee_id
   order by effective_from desc limit 1;
  if found then v_ctc := (public.salary_breakup(ss.id) ->> 'annual_ctc')::numeric; end if;

  vars := jsonb_build_object(
    'letter_date',            to_char(coalesce(_letter_date, public.local_today(e.region_id)), fmt),
    'company_name',           s.company_name,
    'legal_name',             coalesce(s.legal_name, s.company_name),
    'company_address',        coalesce(s.address, '[Company Address]'),
    'signatory_name',         coalesce(s.signatory_name, '[Signatory Name]'),
    'signatory_designation',  s.signatory_designation,
    'employee_name',          e.full_name,
    'emp_code',               e.emp_code,
    'designation',            coalesce(e.designation_title, '[Designation]'),
    'department',             coalesce(e.department_name, '[Department]'),
    'date_of_joining',        to_char(e.date_of_joining, fmt),
    'work_location',          coalesce(e.work_location, '[Work Location]'),
    'reporting_manager',      coalesce(e.manager_name, '[Reporting Manager]'),
    'annual_ctc',             case when v_ctc is null then '[CTC]'
                                   else e.currency || ' ' || to_char(v_ctc, 'FM99,99,99,99,990') end,
    'last_working_day',       coalesce(to_char(e.last_working_day, fmt), '[Last Working Day]'),
    'confirmation_date',      coalesce(to_char(e.confirmation_date, fmt), '[Confirmation Date]'),
    'probation_months',       s.probation_months::text,
    'notice_days_probation',  s.notice_days_probation::text,
    'notice_days_confirmed',  s.notice_days_confirmed::text,
    'office_hours',           to_char(e.office_start_time, 'FMHH12:MI AM') || ' to ' || to_char(e.office_end_time, 'FMHH12:MI AM'),
    'salary_pay_day',         s.salary_pay_day::text
  ) || coalesce(_extra, '{}');

  v_body := t.body;
  v_subject := coalesce(t.subject, '');
  for k, v in select key, value from jsonb_each_text(vars) loop
    v_body    := replace(v_body,    '{{' || k || '}}', coalesce(v, ''));
    v_subject := replace(v_subject, '{{' || k || '}}', coalesce(v, ''));
  end loop;

  return jsonb_build_object('code', t.code, 'title', t.title, 'subject', v_subject, 'body', v_body);
end;
$$;

create or replace function public.issue_letter(
  _code text, _employee_id uuid, _letter_date date default null, _extra jsonb default '{}'
) returns public.issued_letters language plpgsql security definer set search_path = public as $$
declare
  v_letter jsonb := public.render_letter(_code, _employee_id, _letter_date, _extra);
  v_row    public.issued_letters;
begin
  insert into public.issued_letters (employee_id, template_code, letter_date, content)
  values (_employee_id, _code, coalesce(_letter_date, public.local_today(public.employee_region_id(_employee_id))),
          v_letter ->> 'body')
  returning * into v_row;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------
-- Policies
-- ---------------------------------------------------------------------
create or replace function public.approve_policy(_policy_id uuid, _effective_date date default null)
returns public.policy_documents language plpgsql security definer set search_path = public as $$
declare p public.policy_documents;
begin
  perform public.assert_role(array['super_admin']::public.app_role[]);
  update public.policy_documents
     set status = 'approved',
         effective_date = coalesce(_effective_date, public.local_today()),
         next_review_date = (coalesce(_effective_date, public.local_today()) + interval '12 months')::date,
         approved_by = auth.uid(), approved_at = now()
   where id = _policy_id
  returning * into p;
  if not found then raise exception 'Policy not found'; end if;
  return p;
end;
$$;

create or replace function public.acknowledge_policy(_policy_id uuid)
returns public.policy_acknowledgements language plpgsql security definer set search_path = public as $$
declare
  p     public.policy_documents;
  v_emp uuid := public.current_employee_id();
  v_row public.policy_acknowledgements;
begin
  if v_emp is null then raise exception 'No employee profile is linked to this account'; end if;
  select * into p from public.policy_documents where id = _policy_id;
  if not found then raise exception 'Policy not found'; end if;
  insert into public.policy_acknowledgements (policy_id, employee_id, policy_version)
  values (_policy_id, v_emp, p.version)
  on conflict (policy_id, employee_id, policy_version) do update set acknowledged_at = public.policy_acknowledgements.acknowledged_at
  returning * into v_row;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------
-- Compliance calendar
-- ---------------------------------------------------------------------
-- Next due date >= today; skips the current period if it was already marked done.
create or replace function public.compliance_next_due(_c public.compliance_items, _today date)
returns date language plpgsql stable as $$
declare
  d      date;
  period interval;
  mk     date;
begin
  if _c.frequency = 'as_applicable' or _c.due_day is null then return null; end if;
  if _c.frequency = 'monthly' then
    period := interval '1 month';
    mk := date_trunc('month', _today)::date;
    d  := least(mk + (_c.due_day - 1), (mk + interval '1 month - 1 day')::date);
    if d < _today then
      mk := (mk + interval '1 month')::date;
      d  := least(mk + (_c.due_day - 1), (mk + interval '1 month - 1 day')::date);
    end if;
  else
    if _c.due_month is null then return null; end if;
    period := interval '1 year';
    mk := make_date(extract(year from _today)::int, _c.due_month, 1);
    d  := least(mk + (_c.due_day - 1), (mk + interval '1 month - 1 day')::date);
    if d < _today then
      mk := (mk + interval '1 year')::date;
      d  := least(mk + (_c.due_day - 1), (mk + interval '1 month - 1 day')::date);
    end if;
  end if;
  if _c.last_completed_on is not null and _c.last_completed_on > (d - period)::date then
    mk := date_trunc('month', (d + period)::date)::date;
    d  := least(mk + (_c.due_day - 1), (mk + interval '1 month - 1 day')::date);
  end if;
  return d;
end;
$$;

create view public.compliance_calendar with (security_invoker = true) as
select c.*,
       n.next_due_date,
       (n.next_due_date - public.local_today()) as days_left,
       case when n.next_due_date is null then null
            when n.next_due_date - public.local_today() <= 7  then 'Due within 7 days'
            when n.next_due_date - public.local_today() <= 30 then 'Due this month'
            else 'Upcoming' end as alert
from public.compliance_items c
cross join lateral (select public.compliance_next_due(c, public.local_today()) as next_due_date) n
where c.is_active;

create or replace function public.mark_compliance_done(_item_id uuid, _done_on date default null)
returns public.compliance_items language plpgsql security definer set search_path = public as $$
declare c public.compliance_items;
begin
  perform public.assert_role(array['super_admin','hr','accounts']::public.app_role[]);
  update public.compliance_items set last_completed_on = coalesce(_done_on, public.local_today())
   where id = _item_id returning * into c;
  if not found then raise exception 'Compliance item not found'; end if;
  return c;
end;
$$;

-- ---------------------------------------------------------------------
-- Insurance register (renewal status)
-- ---------------------------------------------------------------------
create view public.insurance_register with (security_invoker = true) as
select p.*, e.full_name, e.emp_code,
       (p.end_date - public.local_today()) as days_to_expiry,
       case when p.end_date is null then 'Active'
            when p.end_date < public.local_today() then 'Expired'
            when p.end_date - public.local_today() <= (select insurance_renewal_alert_days from public.company_settings where id = 1)
                 then 'Renew Soon'
            else 'Active' end as renewal_status
from public.insurance_policies p
join public.employees e on e.id = p.employee_id;

-- ---------------------------------------------------------------------
-- Employee dashboard
-- ---------------------------------------------------------------------
create or replace function public.dashboard_summary()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_emp    public.employees;
  v_today  date;
  v_hr     boolean := public.is_hr_admin();
  v_pay    boolean := public.is_payroll_admin();
begin
  select * into v_emp from public.employees where id = public.current_employee_id();
  v_today := public.local_today(v_emp.region_id);
  return jsonb_build_object(
    'today', v_today,
    'employee', case when v_emp.id is null then null else jsonb_build_object(
        'id', v_emp.id, 'name', v_emp.full_name, 'emp_code', v_emp.emp_code, 'region_id', v_emp.region_id,
        'on_probation', public.is_on_probation(v_emp.id), 'probation_end_date', v_emp.probation_end_date) end,
    'roles', (select coalesce(jsonb_agg(r), '[]') from public.my_roles() r),
    'headcount', (select count(*) from public.employees where status in ('active','on_notice')),
    'present_today', case when v_hr then
        (select count(*) from public.attendance where attendance_date = v_today and check_in is not null) end,
    'on_leave_today', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'employee_id', e.id, 'name', e.full_name, 'is_half_day', l.is_half_day)), '[]')
          from public.leave_requests l join public.employees e on e.id = l.employee_id
         where l.status = 'approved' and v_today between l.start_date and l.end_date),
    'birthdays_this_month', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'employee_id', id, 'name', full_name, 'day', extract(day from date_of_birth)::int)
                 order by extract(day from date_of_birth)), '[]')
          from public.employees
         where status in ('active','on_notice') and date_of_birth is not null
           and extract(month from date_of_birth) = extract(month from v_today)),
    'upcoming_holidays', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'date', holiday_date, 'name', name, 'is_optional', is_optional) order by holiday_date), '[]')
          from (select * from public.holidays
                 where holiday_date >= v_today
                   and (region_id is null or region_id = v_emp.region_id or v_emp.id is null)
                 order by holiday_date limit 5) h),
    'announcements', (
        select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'body', body, 'is_pinned', is_pinned,
                 'publish_at', publish_at) order by is_pinned desc, publish_at desc), '[]')
          from (select * from public.announcements
                 where publish_at <= now() and (expires_at is null or expires_at > now())
                 order by is_pinned desc, publish_at desc limit 5) a),
    'pending_approvals', jsonb_build_object(
        'leave', (select count(*) from public.leave_requests l
                   where l.status = 'pending' and l.employee_id is distinct from v_emp.id
                     and (v_hr or public.is_manager_of(l.employee_id))),
        'expenses', (select count(*) from public.expense_claims c
                      where c.status = 'pending' and c.employee_id is distinct from v_emp.id
                        and (v_pay or public.is_manager_of(c.employee_id))),
        'comp_off', (select count(*) from public.comp_off_credits c
                      where c.status = 'pending' and c.employee_id is distinct from v_emp.id
                        and (v_hr or public.is_manager_of(c.employee_id))),
        'regularizations', (select count(*) from public.attendance_regularizations c
                      where c.status = 'pending' and c.employee_id is distinct from v_emp.id
                        and (v_hr or public.is_manager_of(c.employee_id)))),
    'my_attendance_today', (
        select to_jsonb(a) from public.attendance a
         where a.employee_id = v_emp.id and a.attendance_date = v_today),
    'my_wfh_used_this_month', (
        select count(*) from public.attendance a
         where a.employee_id = v_emp.id and a.is_wfh
           and date_trunc('month', a.attendance_date) = date_trunc('month', v_today)),
    'my_late_marks_this_month', (
        select count(*) from public.attendance a
         where a.employee_id = v_emp.id and a.is_late
           and date_trunc('month', a.attendance_date) = date_trunc('month', v_today)),
    'my_leave_balances', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'leave_type_id', t.id, 'code', t.code, 'name', t.name,
                 'allocated', b.allocated + b.carried_forward + b.adjustment,
                 'used', b.used,
                 'available', public.leave_usable(v_emp.id, t.id, b.year)) order by t.sort_order), '[]')
          from public.leave_balances b join public.leave_types t on t.id = b.leave_type_id
         where b.employee_id = v_emp.id and b.year = extract(year from v_today)::int),
    'my_comp_off_available', public.comp_off_available(v_emp.id, v_today),
    'my_pending_policy_acks', (
        select count(*) from public.policy_documents p
         where p.status = 'approved'
           and not exists (select 1 from public.policy_acknowledgements a
                            where a.policy_id = p.id and a.employee_id = v_emp.id and a.policy_version = p.version))
  );
end;
$$;

-- ---------------------------------------------------------------------
-- HR dashboard (the "HR Dashboard" sheet)
-- ---------------------------------------------------------------------
create or replace function public.hr_dashboard(_from date default null, _to date default null, _payroll_month date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today  date := public.local_today();
  v_from   date := date_trunc('month', coalesce(_from, (date_trunc('month', public.local_today()) - interval '5 months')::date))::date;
  v_to     date := date_trunc('month', coalesce(_to, public.local_today()))::date;
  v_pm     date := date_trunc('month', coalesce(_payroll_month, (date_trunc('month', public.local_today()) - interval '1 month')::date))::date;
  v_months jsonb;
  v_opening numeric;
begin
  perform public.assert_role(array['super_admin','hr','accounts']::public.app_role[]);

  -- Month-by-month budget vs actual
  select coalesce(jsonb_agg(row_to_json(m) order by m.month_start), '[]') into v_months
  from (
    select gs::date as month_start,
           to_char(gs, 'Mon YYYY') as label,
           coalesce((select sum(amount) from public.budgets b where b.month = gs::date), 0) as budget,
           coalesce((select sum(p.employer_cost) from public.payslips p
                      join public.payroll_runs r on r.id = p.payroll_run_id
                     where r.status in ('approved','paid')
                       and make_date(r.year, r.month, 1) = gs::date), 0) as salary,
           coalesce((select sum(purchase_cost) from public.assets
                     where date_trunc('month', purchase_date) = gs), 0) as assets,
           coalesce((select sum(approved_amount) from public.expense_claims
                     where status in ('approved','paid') and make_date(pay_year, pay_month, 1) = gs::date), 0) as reimbursements,
           coalesce((select sum(employer_cost) from public.insurance_policies
                     where date_trunc('month', start_date) = gs), 0) as insurance,
           coalesce((select sum(actual_override) from public.budgets b
                     where b.month = gs::date and b.category = 'Other Expenses'), 0) as other
    from generate_series(v_from, v_to, interval '1 month') gs
  ) m;

  return jsonb_build_object(
    'range', jsonb_build_object('from', v_from, 'to', v_to, 'payroll_month', v_pm),
    'monthly', (select coalesce(jsonb_agg(x || jsonb_build_object(
                  'total_actual', (x->>'salary')::numeric + (x->>'assets')::numeric + (x->>'reimbursements')::numeric
                                  + (x->>'insurance')::numeric + (x->>'other')::numeric)), '[]')
                from jsonb_array_elements(v_months) x),
    'totals', (select jsonb_build_object(
                  'budget', coalesce(sum((x->>'budget')::numeric), 0),
                  'salary', coalesce(sum((x->>'salary')::numeric), 0),
                  'assets', coalesce(sum((x->>'assets')::numeric), 0),
                  'reimbursements', coalesce(sum((x->>'reimbursements')::numeric), 0),
                  'insurance', coalesce(sum((x->>'insurance')::numeric), 0),
                  'other', coalesce(sum((x->>'other')::numeric), 0))
               from jsonb_array_elements(v_months) x),
    'headcount', jsonb_build_object(
        'active', (select count(*) from public.employees where status = 'active'),
        'on_notice', (select count(*) from public.employees where status = 'on_notice'),
        'exited', (select count(*) from public.employees where status = 'exited'),
        'absconding', (select count(*) from public.employees where status = 'absconding'),
        'on_probation', (select count(*) from public.employees e where e.status = 'active' and public.is_on_probation(e.id)),
        'by_department', (select coalesce(jsonb_agg(to_jsonb(x) order by x.department), '[]')
                            from (select coalesce(d.name, 'Unassigned') as department,
                                         count(*) filter (where e.status = 'active')    as active,
                                         count(*) filter (where e.status = 'on_notice') as on_notice
                                    from public.employees e left join public.departments d on d.id = e.department_id
                                   where e.status in ('active','on_notice')
                                   group by d.name) x),
        'by_region', (select coalesce(jsonb_agg(jsonb_build_object('region', r.name, 'count', c)), '[]')
                        from (select region_id, count(*) c from public.employees
                               where status in ('active','on_notice') group by region_id) x
                        join public.regions r on r.id = x.region_id)),
    'assets', (select coalesce(jsonb_agg(to_jsonb(x) order by x.type), '[]')
                 from (select asset_type as type, count(*) as total,
                              count(*) filter (where status = 'issued')   as issued,
                              count(*) filter (where status = 'in_stock') as in_stock,
                              coalesce(sum(purchase_cost), 0)             as value
                         from public.assets group by asset_type) x),
    'payroll_snapshot', (
        select jsonb_build_object(
          'month', v_pm, 'status', r.status,
          'employees', r.employee_count, 'earned_gross', r.total_gross, 'deductions', r.total_deductions,
          'reimbursements', r.total_reimbursements, 'net_pay', r.total_net, 'employer_cost', r.total_employer_cost)
        from public.payroll_runs r where r.year = extract(year from v_pm) and r.month = extract(month from v_pm)),
    'alerts', jsonb_build_object(
        'incomplete_documents', (select count(distinct employee_id) from public.employee_checklist_items
                                  where kind = 'joining' and status = 'pending'
                                    and item_key in ('offer_letter','appointment_letter','nda','kyc_docs','bank_details')),
        'pending_leave_requests', (select count(*) from public.leave_requests where status = 'pending'),
        'pending_reimbursements', (select count(*) from public.expense_claims where status = 'pending'),
        'salary_payment_pending', (select count(*) from public.payroll_runs where status <> 'paid'),
        'employees_on_probation', (select count(*) from public.employees e where e.status = 'active' and public.is_on_probation(e.id)),
        'probation_ending_30_days', (select count(*) from public.employees e
                                     where e.status = 'active' and public.is_on_probation(e.id)
                                       and e.probation_end_date between v_today and v_today + 30),
        'joining_checklists_incomplete', (select count(*) from public.checklist_progress where kind = 'joining' and completion_pct < 100),
        'exit_checklists_incomplete', (select count(*) from public.checklist_progress where kind = 'exit' and completion_pct < 100),
        'fnf_pending', (select count(*) from public.employee_exits where fnf_status <> 'paid'),
        'insurance_renew_soon', (select count(*) from public.insurance_register where renewal_status = 'Renew Soon'),
        'insurance_expired', (select count(*) from public.insurance_register where renewal_status = 'Expired'),
        'compliance_due_7_days', (select count(*) from public.compliance_calendar where days_left between 0 and 7),
        'policies_pending_approval', (select count(*) from public.policy_documents where status = 'draft'),
        'active_pips', (select count(*) from public.pips where status = 'active')),
    'document_status', (select coalesce(jsonb_agg(jsonb_build_object(
                          'item', label, 'completed', done, 'pending', pending)), '[]')
                        from (select item_key, min(label) label,
                                     count(*) filter (where status <> 'pending') done,
                                     count(*) filter (where status = 'pending') pending
                                from public.employee_checklist_items
                               where kind = 'joining'
                                 and item_key in ('offer_letter','appointment_letter','nda','kyc_docs','bank_details')
                               group by item_key) d),
    'onboarding', jsonb_build_object(
        'not_started', (select count(*) from public.checklist_progress where kind = 'joining' and completion_pct = 0),
        'in_progress', (select count(*) from public.checklist_progress where kind = 'joining' and completion_pct between 1 and 99),
        'completed',   (select count(*) from public.checklist_progress where kind = 'joining' and completion_pct = 100)),
    'insurance', (select coalesce(jsonb_agg(jsonb_build_object('status', renewal_status, 'policies', c)), '[]')
                    from (select renewal_status, count(*) c from public.insurance_register group by renewal_status) i),
    'kra_distribution', (select coalesce(jsonb_agg(jsonb_build_object('rating', b.rating, 'employees',
                            (select count(*) from public.kra_reviews r
                              where r.rating = b.rating and r.status in ('approved','closed')
                                and (r.year, r.quarter) = (select year, quarter from public.kra_reviews
                                                            where status in ('approved','closed')
                                                            order by year desc, quarter desc limit 1)))
                            order by b.min_score), '[]')
                         from public.kra_rating_bands b),
    'leave_by_month', (select coalesce(jsonb_agg(jsonb_build_object('month', m, 'by_type', by_type) order by m), '[]')
                         from (select l.m, jsonb_object_agg(t.code, l.total) by_type
                                 from (select leave_type_id, extract(month from start_date)::int m, sum(days) total
                                         from public.leave_requests
                                        where status = 'approved' and extract(year from start_date) = extract(year from v_to)
                                        group by leave_type_id, extract(month from start_date)) l
                                 join public.leave_types t on t.id = l.leave_type_id
                                group by l.m) lm),
    'top_ctc', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'monthly_ctc', ctc) order by ctc desc), '[]')
                  from (select e.full_name name,
                               (public.salary_breakup(ss.id) ->> 'monthly_ctc')::numeric ctc
                          from public.employees e
                          cross join lateral (select id from public.salary_structures
                                               where employee_id = e.id order by effective_from desc limit 1) ss
                         where e.status in ('active','on_notice')
                         order by 2 desc limit 10) t)
  );
end;
$$;
