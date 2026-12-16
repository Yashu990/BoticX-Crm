-- =====================================================================
-- BoticX Labs Office CRM — 2/5 Core functions: helpers, employees, leave,
-- comp off, attendance, salary, payroll, reimbursements.
-- All RPCs are SECURITY DEFINER and do their own permission checks.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Generic: updated_at
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array[
    'company_settings','regions','departments','designations','employees','employee_sensitive',
    'leave_types','leave_balances','leave_requests','attendance','salary_structures',
    'payroll_runs','payslips','expense_claims','kra_reviews','kra_items','pips',
    'employee_exits','insurance_policies','announcements','assets','letter_templates',
    'policy_documents','compliance_items','budgets'
  ] loop
    execute format(
      'create trigger set_updated_at before update on public.%I
         for each row execute function public.set_updated_at()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Role & identity helpers
-- ---------------------------------------------------------------------
create or replace function public.has_role(_role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = auth.uid() and role = _role);
$$;

create or replace function public.has_any_role(_roles public.app_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = auth.uid() and role = any (_roles));
$$;

create or replace function public.is_hr_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_any_role(array['super_admin','hr']::public.app_role[]);
$$;

create or replace function public.is_payroll_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_any_role(array['super_admin','hr','accounts']::public.app_role[]);
$$;

create or replace function public.current_employee_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.employees where user_id = auth.uid();
$$;

-- Direct reportee check (reporting_manager_id = me)
create or replace function public.is_manager_of(_employee_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.employees e
    where e.id = _employee_id
      and e.reporting_manager_id is not null
      and e.reporting_manager_id = public.current_employee_id()
  );
$$;

create or replace function public.my_roles()
returns setof public.app_role language sql stable security definer set search_path = public as $$
  select role from public.user_roles where user_id = auth.uid();
$$;

-- Raises unless the caller has one of the roles.
-- A null auth.uid() with no JWT role means service_role / SQL editor: allowed.
create or replace function public.assert_role(_roles public.app_role[])
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then
    if coalesce(auth.role(), '') in ('anon', 'authenticated') then
      raise exception 'Permission denied' using errcode = '42501';
    end if;
    return;
  end if;
  if not public.has_any_role(_roles) then
    raise exception 'Permission denied' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.settings()
returns public.company_settings language sql stable security definer set search_path = public as $$
  select * from public.company_settings where id = 1;
$$;

-- ---------------------------------------------------------------------
-- Calendar helpers (region aware)
-- ---------------------------------------------------------------------
create or replace function public.default_region_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.regions order by is_default desc, created_at limit 1;
$$;

create or replace function public.employee_region_id(_employee_id uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select coalesce((select region_id from public.employees where id = _employee_id), public.default_region_id());
$$;

-- Today's date in a region's timezone (default region when null)
create or replace function public.local_today(_region_id uuid default null)
returns date language sql stable security definer set search_path = public as $$
  select (now() at time zone coalesce(
            (select timezone from public.regions where id = coalesce(_region_id, public.default_region_id())),
            'Asia/Kolkata'))::date;
$$;

create or replace function public.is_working_day(_d date, _region_id uuid default null)
returns boolean language sql stable security definer set search_path = public as $$
  select not (
       extract(dow from _d)::smallint = any (r.weekly_offs)
    or (extract(dow from _d) = 6
        and ((extract(day from _d)::int - 1) / 7 + 1)::smallint = any (r.off_saturdays))
    or exists (select 1 from public.holidays h
                where h.holiday_date = _d and not h.is_optional
                  and (h.region_id is null or h.region_id = r.id))
  )
  from public.regions r where r.id = coalesce(_region_id, public.default_region_id());
$$;

create or replace function public.count_working_days(_from date, _to date, _region_id uuid default null)
returns numeric language sql stable security definer set search_path = public as $$
  select count(*)::numeric
  from generate_series(_from, _to, interval '1 day') as g(d)
  where public.is_working_day(g.d::date, _region_id);
$$;

-- Nearest working day strictly before (_dir = -1) or after (_dir = 1) a date
create or replace function public.adjacent_working_day(_d date, _dir int, _region_id uuid)
returns date language plpgsql stable security definer set search_path = public as $$
declare d date := _d;
begin
  for i in 1..30 loop
    d := d + _dir;
    if public.is_working_day(d, _region_id) then return d; end if;
  end loop;
  return d;
end;
$$;

-- ---------------------------------------------------------------------
-- Audit log
-- ---------------------------------------------------------------------
create or replace function public.audit_row_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end;
  v_rec jsonb := coalesce(v_new, v_old);
begin
  insert into public.audit_logs (actor_id, action, table_name, record_id, old_data, new_data)
  values (auth.uid(), tg_op, tg_table_name,
          coalesce(v_rec ->> 'id', v_rec ->> 'employee_id'), v_old, v_new);
  return coalesce(new, old);
end;
$$;

do $$
declare t text;
begin
  foreach t in array array[
    'company_settings','regions','employees','employee_sensitive','user_roles','salary_structures',
    'payroll_runs','payroll_adjustments','leave_balances','employee_exits','kra_reviews','policy_documents'
  ] loop
    execute format(
      'create trigger audit_changes after insert or update or delete on public.%I
         for each row execute function public.audit_row_change()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Leave balance allocation
-- ---------------------------------------------------------------------
-- Internal (no permission check). Idempotent: existing balances are untouched.
-- Mid-year joiners get a pro-rated quota (rounded to 0.5). Respects gender / employment-type eligibility.
create or replace function public._allocate_leave_balances(_year int, _employee_id uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into public.leave_balances (employee_id, leave_type_id, year, allocated, carried_forward)
  select
    e.id, lt.id, _year,
    case when e.date_of_joining > make_date(_year, 1, 1)
         then round(lt.annual_quota * (13 - extract(month from e.date_of_joining)) / 12 * 2) / 2
         else lt.annual_quota end,
    case when lt.carry_forward and prev.id is not null
         then greatest(0, least(prev.available, coalesce(lt.max_carry_forward, prev.available)))
         else 0 end
  from public.employees e
  cross join public.leave_types lt
  left join public.leave_balances prev
         on prev.employee_id = e.id and prev.leave_type_id = lt.id and prev.year = _year - 1
  where lt.is_active
    and lt.annual_quota is not null
    and (lt.eligible_gender is null or lt.eligible_gender = e.gender)
    and (lt.eligible_employment_types is null or e.employment_type = any (lt.eligible_employment_types))
    and e.status in ('active', 'on_notice')
    and e.date_of_joining <= make_date(_year, 12, 31)
    and (_employee_id is null or e.id = _employee_id)
  on conflict (employee_id, leave_type_id, year) do nothing;

  get diagnostics n = row_count;
  return n;
end;
$$;

-- RPC for HR: run at the start of each year, or after adding a new leave type / employee type change.
create or replace function public.allocate_leave_balances(_year int)
returns int language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_role(array['super_admin','hr']::public.app_role[]);
  return public._allocate_leave_balances(_year, null);
end;
$$;

-- Usable balance. For accruing types (EL 1.25/month) only the days accrued so far are usable.
create or replace function public.leave_usable(_employee_id uuid, _leave_type_id uuid, _year int)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare
  b        public.leave_balances;
  t        public.leave_types;
  v_doj    date;
  v_today  date := public.local_today(public.employee_region_id(_employee_id));
  v_months numeric;
begin
  select * into t from public.leave_types where id = _leave_type_id;
  select * into b from public.leave_balances
   where employee_id = _employee_id and leave_type_id = _leave_type_id and year = _year;
  if not found then return 0; end if;
  if t.accrual_per_month is null then return b.available; end if;

  select date_of_joining into v_doj from public.employees where id = _employee_id;
  if _year < extract(year from v_today) then
    v_months := 12;
  elsif _year > extract(year from v_today) then
    v_months := 0;
  else
    v_months := extract(month from v_today)
              - case when extract(year from v_doj) = _year then extract(month from v_doj) - 1 else 0 end;
  end if;
  return least(b.allocated, t.accrual_per_month * greatest(v_months, 0))
         + b.carried_forward + b.adjustment - b.used;
end;
$$;

create or replace function public.is_on_probation(_employee_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select confirmation_date is null and employment_type in ('full_time','part_time')
  from public.employees where id = _employee_id;
$$;

-- ---------------------------------------------------------------------
-- Employee lifecycle
-- ---------------------------------------------------------------------
create or replace function public.next_emp_code()
returns text language sql stable security definer set search_path = public as $$
  select s.emp_code_prefix || lpad((coalesce(max(substring(e.emp_code from length(s.emp_code_prefix) + 1)::int), 0) + 1)::text, 3, '0')
  from public.company_settings s
  left join public.employees e
         on e.emp_code like s.emp_code_prefix || '%'
        and substring(e.emp_code from length(s.emp_code_prefix) + 1) ~ '^[0-9]+$'
  where s.id = 1
  group by s.emp_code_prefix;
$$;

-- Defaults: emp code, region, probation end date, login link by email
create or replace function public.employee_defaults()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.emp_code is null or new.emp_code = '' then
    new.emp_code := public.next_emp_code();
  end if;
  if new.region_id is null then
    new.region_id := public.default_region_id();
  end if;
  if new.probation_end_date is null and new.employment_type in ('full_time','part_time')
     and (tg_op = 'INSERT' or new.date_of_joining is distinct from old.date_of_joining) then
    new.probation_end_date := (new.date_of_joining
                               + make_interval(months => (select probation_months from public.company_settings where id = 1))
                               - interval '1 day')::date;
  end if;
  if new.user_id is null then
    select u.id into new.user_id
    from auth.users u
    where lower(u.email) = lower(new.email)
      and not exists (select 1 from public.employees x where x.user_id = u.id and x.id <> new.id)
    limit 1;
  end if;
  return new;
end;
$$;
create trigger employee_defaults
  before insert or update of email, date_of_joining, employment_type on public.employees
  for each row execute function public.employee_defaults();

-- Create a checklist for an employee from the active templates (idempotent).
create or replace function public._create_checklist(_employee_id uuid, _kind public.checklist_kind)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into public.employee_checklist_items (employee_id, kind, item_key, label, responsible, sort_order)
  select _employee_id, t.kind, t.item_key, t.label, t.responsible, t.sort_order
  from public.checklist_templates t
  where t.kind = _kind and t.is_active
  on conflict (employee_id, kind, item_key) do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- New employee: private-info row, this year's leave balances, joining checklist.
create or replace function public.handle_employee_created()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.employee_sensitive (employee_id) values (new.id) on conflict do nothing;
  perform public._allocate_leave_balances(extract(year from public.local_today(new.region_id))::int, new.id);
  perform public._create_checklist(new.id, 'joining');
  return null;
end;
$$;
create trigger on_employee_created
  after insert on public.employees
  for each row execute function public.handle_employee_created();

-- Whenever an employee gets a login, give it the 'employee' role.
create or replace function public.grant_employee_role()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is not null and (tg_op = 'INSERT' or old.user_id is distinct from new.user_id) then
    insert into public.user_roles (user_id, role) values (new.user_id, 'employee')
    on conflict (user_id, role) do nothing;
  end if;
  return null;
end;
$$;
create trigger grant_employee_role
  after insert or update on public.employees
  for each row execute function public.grant_employee_role();

-- New login (invite / created by admin): link to the employee with the same email.
create or replace function public.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.employees
     set user_id = new.id
   where user_id is null and lower(email) = lower(new.email);

  -- Bootstrap: the very first login created while no super admin exists becomes the
  -- super admin (an employee record is created for it if HR hasn't added one yet).
  if new.email is not null
     and not exists (select 1 from public.user_roles where role = 'super_admin') then
    if not exists (select 1 from public.employees where user_id = new.id) then
      insert into public.employees (first_name, email, date_of_joining, region_id, user_id)
      values (coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''),
                       initcap(replace(split_part(new.email, '@', 1), '.', ' '))),
              lower(new.email), public.local_today(), public.default_region_id(), new.id);
    end if;
    insert into public.user_roles (user_id, role) values (new.id, 'super_admin'), (new.id, 'employee')
    on conflict do nothing;
  end if;
  return new;
end;
$$;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- Confirm an employee after probation (HR).
create or replace function public.confirm_employee(_employee_id uuid, _confirmation_date date default null)
returns public.employees language plpgsql security definer set search_path = public as $$
declare v_emp public.employees;
begin
  perform public.assert_role(array['super_admin','hr']::public.app_role[]);
  update public.employees
     set confirmation_date = coalesce(_confirmation_date, public.local_today(region_id))
   where id = _employee_id
  returning * into v_emp;
  if not found then raise exception 'Employee not found'; end if;
  return v_emp;
end;
$$;

-- Employee self-service: update own contact details.
create or replace function public.update_my_profile(
  _phone                      text default null,
  _personal_email             text default null,
  _current_address            text default null,
  _permanent_address          text default null,
  _emergency_contact_name     text default null,
  _emergency_contact_relation text default null,
  _emergency_contact_phone    text default null,
  _nominee_name               text default null,
  _nominee_relation           text default null,
  _blood_group                text default null,
  _avatar_url                 text default null
) returns void language plpgsql security definer set search_path = public as $$
declare v_emp uuid := public.current_employee_id();
begin
  if v_emp is null then raise exception 'No employee profile is linked to this account'; end if;

  update public.employees
     set phone = coalesce(_phone, phone),
         avatar_url = coalesce(_avatar_url, avatar_url)
   where id = v_emp;

  update public.employee_sensitive
     set personal_email             = coalesce(_personal_email, personal_email),
         current_address            = coalesce(_current_address, current_address),
         permanent_address          = coalesce(_permanent_address, permanent_address),
         emergency_contact_name     = coalesce(_emergency_contact_name, emergency_contact_name),
         emergency_contact_relation = coalesce(_emergency_contact_relation, emergency_contact_relation),
         emergency_contact_phone    = coalesce(_emergency_contact_phone, emergency_contact_phone),
         nominee_name               = coalesce(_nominee_name, nominee_name),
         nominee_relation           = coalesce(_nominee_relation, nominee_relation),
         blood_group                = coalesce(_blood_group, blood_group)
   where employee_id = v_emp;
end;
$$;

-- ---------------------------------------------------------------------
-- Leave workflow
-- ---------------------------------------------------------------------
-- Keep leave_balances.used and comp-off credits in sync with approved requests.
create or replace function public.sync_leave_balance()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE','DELETE') and old.status = 'approved' then
    update public.leave_balances
       set used = used - old.days
     where employee_id = old.employee_id and leave_type_id = old.leave_type_id
       and year = extract(year from old.start_date)::int;
    update public.comp_off_credits set used_leave_request_id = null
     where used_leave_request_id = old.id;
  end if;
  if tg_op in ('INSERT','UPDATE') and new.status = 'approved' then
    update public.leave_balances
       set used = used + new.days
     where employee_id = new.employee_id and leave_type_id = new.leave_type_id
       and year = extract(year from new.start_date)::int;
    if (select is_comp_off from public.leave_types where id = new.leave_type_id) then
      update public.comp_off_credits set used_leave_request_id = new.id
       where id in (select id from public.comp_off_credits
                     where employee_id = new.employee_id and status = 'approved'
                       and used_leave_request_id is null and expires_on >= new.start_date
                     order by expires_on
                     limit ceil(new.days)::int);
    end if;
  end if;
  return null;
end;
$$;
create trigger sync_leave_balance
  after insert or update of status, days, leave_type_id, start_date or delete on public.leave_requests
  for each row execute function public.sync_leave_balance();

create or replace function public.comp_off_available(_employee_id uuid, _on date)
returns numeric language sql stable security definer set search_path = public as $$
  select count(*)::numeric from public.comp_off_credits
   where employee_id = _employee_id and status = 'approved'
     and used_leave_request_id is null and expires_on >= _on;
$$;

-- Apply for leave (self, or HR on behalf of someone via _employee_id).
create or replace function public.apply_leave(
  _leave_type_id    uuid,
  _start_date       date,
  _end_date         date,
  _reason           text default null,
  _is_half_day      boolean default false,
  _half_day_session public.half_day_session default null,
  _employee_id      uuid default null,
  _attachment_path  text default null
) returns public.leave_requests language plpgsql security definer set search_path = public as $$
declare
  v_self    boolean := _employee_id is null or _employee_id = public.current_employee_id();
  v_emp     public.employees;
  v_type    public.leave_types;
  v_days    numeric;
  v_avail   numeric;
  v_pending numeric;
  v_today   date;
  v_prev    date;
  v_next    date;
  v_req     public.leave_requests;
begin
  if not v_self then
    perform public.assert_role(array['super_admin','hr']::public.app_role[]);
  end if;
  select * into v_emp from public.employees where id = coalesce(_employee_id, public.current_employee_id());
  if not found then raise exception 'No employee profile is linked to this account'; end if;
  v_today := public.local_today(v_emp.region_id);

  if _end_date < _start_date then raise exception 'End date cannot be before start date'; end if;
  if extract(year from _start_date) <> extract(year from _end_date) then
    raise exception 'A leave request cannot span two calendar years. Please split it into two requests.';
  end if;

  select * into v_type from public.leave_types where id = _leave_type_id and is_active;
  if not found then raise exception 'Invalid or inactive leave type'; end if;

  -- Eligibility
  if v_type.eligible_gender is not null and v_type.eligible_gender is distinct from v_emp.gender then
    raise exception '% is not applicable to this employee', v_type.name;
  end if;
  if v_type.eligible_employment_types is not null and not (v_emp.employment_type = any (v_type.eligible_employment_types)) then
    raise exception '% is not applicable to % employees', v_type.name, replace(v_emp.employment_type::text, '_', '-');
  end if;
  if not v_type.allowed_in_probation and public.is_on_probation(v_emp.id) then
    raise exception '% can be used only after confirmation', v_type.name;
  end if;

  -- Days
  if _is_half_day then
    if not v_type.allow_half_day then raise exception '% cannot be taken as half day', v_type.name; end if;
    if _start_date <> _end_date then raise exception 'Half-day leave must be for a single date'; end if;
    if _half_day_session is null then raise exception 'Please choose first half or second half'; end if;
    if not public.is_working_day(_start_date, v_emp.region_id) then raise exception 'Selected date is not a working day'; end if;
    v_days := 0.5;
  elsif v_type.counts_calendar_days then
    v_days := (_end_date - _start_date) + 1;
  else
    v_days := public.count_working_days(_start_date, _end_date, v_emp.region_id);
    if v_days = 0 then raise exception 'Selected dates contain no working days'; end if;
  end if;

  if v_type.max_consecutive_days is not null and v_days > v_type.max_consecutive_days then
    raise exception '% can be taken for at most % consecutive days', v_type.name, v_type.max_consecutive_days;
  end if;

  -- Advance notice (not enforced when HR applies on behalf)
  if v_self and v_type.min_notice_days > 0 and v_days >= v_type.notice_applies_from_days
     and (_start_date - v_today) < v_type.min_notice_days then
    raise exception '% must be applied at least % day(s) in advance', v_type.name, v_type.min_notice_days;
  end if;

  -- Overlap
  if exists (
    select 1 from public.leave_requests l
    where l.employee_id = v_emp.id
      and l.status in ('pending','approved')
      and l.start_date <= _end_date and l.end_date >= _start_date
      and not (l.is_half_day and _is_half_day and l.half_day_session <> _half_day_session)
  ) then
    raise exception 'A leave request already exists for these dates';
  end if;

  -- Types that cannot be combined (e.g. CL with EL): no adjacent request of those types
  if v_type.code in ('CL','EL') then
    v_prev := public.adjacent_working_day(_start_date, -1, v_emp.region_id);
    v_next := public.adjacent_working_day(_end_date, 1, v_emp.region_id);
    if exists (
      select 1 from public.leave_requests l join public.leave_types t on t.id = l.leave_type_id
      where l.employee_id = v_emp.id and l.status in ('pending','approved')
        and t.code in ('CL','EL') and t.code <> v_type.code
        and l.start_date <= v_next and l.end_date >= v_prev
    ) then
      raise exception 'Casual Leave cannot be combined with Earned Leave';
    end if;
  end if;

  -- Balance
  if v_type.is_comp_off then
    select coalesce(sum(days), 0) into v_pending from public.leave_requests
     where employee_id = v_emp.id and leave_type_id = v_type.id and status = 'pending';
    v_avail := public.comp_off_available(v_emp.id, _start_date);
    if v_avail - v_pending < v_days then
      raise exception 'Insufficient comp off: % available, % pending approval, % requested', v_avail, v_pending, v_days;
    end if;
  elsif v_type.annual_quota is not null then
    if not exists (select 1 from public.leave_balances
                    where employee_id = v_emp.id and leave_type_id = v_type.id
                      and year = extract(year from _start_date)::int) then
      raise exception 'No % balance allocated for %', v_type.name, extract(year from _start_date)::int;
    end if;
    v_avail := public.leave_usable(v_emp.id, v_type.id, extract(year from _start_date)::int);
    select coalesce(sum(days), 0) into v_pending from public.leave_requests
     where employee_id = v_emp.id and leave_type_id = v_type.id and status = 'pending'
       and extract(year from start_date) = extract(year from _start_date);
    if v_avail - v_pending < v_days then
      raise exception 'Insufficient % balance: % available, % pending approval, % requested',
        v_type.name, v_avail, v_pending, v_days;
    end if;
  end if;

  insert into public.leave_requests
    (employee_id, leave_type_id, start_date, end_date, is_half_day, half_day_session, days, reason,
     document_required, attachment_path)
  values
    (v_emp.id, v_type.id, _start_date, _end_date, _is_half_day,
     case when _is_half_day then _half_day_session end, v_days, _reason,
     v_type.certificate_after_days is not null and v_days > v_type.certificate_after_days,
     _attachment_path)
  returning * into v_req;

  return v_req;
end;
$$;

-- Approve / reject (reporting manager or HR/super admin).
create or replace function public.review_leave(_request_id uuid, _approve boolean, _note text default null)
returns public.leave_requests language plpgsql security definer set search_path = public as $$
declare
  v_req  public.leave_requests;
  v_type public.leave_types;
  v_me   uuid := public.current_employee_id();
begin
  select * into v_req from public.leave_requests where id = _request_id for update;
  if not found then raise exception 'Leave request not found'; end if;
  if v_req.status <> 'pending' then raise exception 'This request is already %', v_req.status; end if;
  if not (public.is_hr_admin() or public.is_manager_of(v_req.employee_id)) then
    raise exception 'You are not allowed to review this request' using errcode = '42501';
  end if;
  if v_req.employee_id = v_me and not public.has_role('super_admin') then
    raise exception 'You cannot review your own leave request';
  end if;

  if _approve then
    select * into v_type from public.leave_types where id = v_req.leave_type_id;
    if v_type.is_comp_off then
      if public.comp_off_available(v_req.employee_id, v_req.start_date) < v_req.days then
        raise exception 'Insufficient comp off to approve this request';
      end if;
    elsif v_type.annual_quota is not null
       and public.leave_usable(v_req.employee_id, v_req.leave_type_id, extract(year from v_req.start_date)::int) < v_req.days then
      raise exception 'Insufficient leave balance to approve this request';
    end if;
  end if;

  update public.leave_requests
     set status      = case when _approve then 'approved' else 'rejected' end::public.leave_status,
         reviewed_by = v_me,
         reviewed_at = now(),
         review_note = _note
   where id = _request_id
  returning * into v_req;

  return v_req;
end;
$$;

-- Cancel: employee can cancel pending, or approved leave that has not started; HR can cancel any.
create or replace function public.cancel_leave(_request_id uuid, _note text default null)
returns public.leave_requests language plpgsql security definer set search_path = public as $$
declare v_req public.leave_requests;
begin
  select * into v_req from public.leave_requests where id = _request_id for update;
  if not found then raise exception 'Leave request not found'; end if;
  if v_req.status not in ('pending','approved') then
    raise exception 'Only pending or approved requests can be cancelled';
  end if;

  if public.is_hr_admin() then
    null;
  elsif v_req.employee_id = public.current_employee_id() then
    if v_req.status = 'approved'
       and v_req.start_date <= public.local_today(public.employee_region_id(v_req.employee_id)) then
      raise exception 'Leave that has already started can only be cancelled by HR';
    end if;
  else
    raise exception 'You are not allowed to cancel this request' using errcode = '42501';
  end if;

  update public.leave_requests
     set status = 'cancelled', review_note = coalesce(_note, review_note)
   where id = _request_id
  returning * into v_req;
  return v_req;
end;
$$;

-- Attach a document (e.g. medical certificate) to own leave request
create or replace function public.attach_leave_document(_request_id uuid, _path text)
returns public.leave_requests language plpgsql security definer set search_path = public as $$
declare v_req public.leave_requests;
begin
  update public.leave_requests set attachment_path = _path
   where id = _request_id
     and (employee_id = public.current_employee_id() or public.is_hr_admin())
  returning * into v_req;
  if not found then raise exception 'Leave request not found'; end if;
  return v_req;
end;
$$;

-- ---------------------------------------------------------------------
-- Comp off
-- ---------------------------------------------------------------------
create or replace function public.request_comp_off(_work_date date, _reason text default null)
returns public.comp_off_credits language plpgsql security definer set search_path = public as $$
declare
  v_emp public.employees;
  v_row public.comp_off_credits;
begin
  select * into v_emp from public.employees where id = public.current_employee_id();
  if not found then raise exception 'No employee profile is linked to this account'; end if;
  if _work_date > public.local_today(v_emp.region_id) then raise exception 'Work date cannot be in the future'; end if;
  if public.is_working_day(_work_date, v_emp.region_id) then
    raise exception 'Comp off can only be claimed for work on a weekly off or holiday';
  end if;
  insert into public.comp_off_credits (employee_id, work_date, reason, expires_on)
  values (v_emp.id, _work_date, _reason,
          _work_date + (select comp_off_validity_days from public.company_settings where id = 1))
  returning * into v_row;
  return v_row;
end;
$$;

create or replace function public.review_comp_off(_credit_id uuid, _approve boolean, _note text default null)
returns public.comp_off_credits language plpgsql security definer set search_path = public as $$
declare v_row public.comp_off_credits;
begin
  select * into v_row from public.comp_off_credits where id = _credit_id for update;
  if not found then raise exception 'Comp off request not found'; end if;
  if v_row.status <> 'pending' then raise exception 'This request is already %', v_row.status; end if;
  if not (public.is_hr_admin() or public.is_manager_of(v_row.employee_id)) then
    raise exception 'You are not allowed to review this request' using errcode = '42501';
  end if;
  if v_row.employee_id = public.current_employee_id() and not public.has_role('super_admin') then
    raise exception 'You cannot review your own request';
  end if;
  update public.comp_off_credits
     set status = case when _approve then 'approved' else 'rejected' end::public.request_status,
         reviewed_by = public.current_employee_id(), reviewed_at = now(), review_note = _note
   where id = _credit_id
  returning * into v_row;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------
-- Attendance (server time — cannot be spoofed from the browser)
-- ---------------------------------------------------------------------
create or replace function public.check_in(_is_wfh boolean default false, _note text default null)
returns public.attendance language plpgsql security definer set search_path = public as $$
declare
  v_emp   public.employees;
  r       public.regions;
  s       public.company_settings := public.settings();
  v_now   timestamptz := now();
  v_local timestamp;
  v_row   public.attendance;
  v_wfh   int;
begin
  select * into v_emp from public.employees where id = public.current_employee_id();
  if not found then raise exception 'No employee profile is linked to this account'; end if;
  select * into r from public.regions where id = v_emp.region_id;
  v_local := v_now at time zone r.timezone;

  if exists (select 1 from public.attendance
              where employee_id = v_emp.id and attendance_date = v_local::date and check_in is not null) then
    raise exception 'You have already checked in today';
  end if;

  if _is_wfh then
    select count(*) into v_wfh from public.attendance
     where employee_id = v_emp.id and is_wfh
       and date_trunc('month', attendance_date) = date_trunc('month', v_local::date);
    if v_wfh >= s.wfh_days_per_month then
      raise exception 'Work-from-home limit of % days this month is reached', s.wfh_days_per_month;
    end if;
  end if;

  insert into public.attendance (employee_id, attendance_date, check_in, status, is_wfh, is_late, source, note)
  values (v_emp.id, v_local::date, v_now, 'present', _is_wfh,
          public.is_working_day(v_local::date, r.id)
            and v_local::time > r.office_start_time + make_interval(mins => s.late_grace_minutes),
          'web', _note)
  on conflict (employee_id, attendance_date) do update
     set check_in = excluded.check_in,
         status   = excluded.status,
         is_wfh   = excluded.is_wfh,
         is_late  = excluded.is_late,
         source   = excluded.source,
         note     = coalesce(excluded.note, public.attendance.note)
  returning * into v_row;

  return v_row;
end;
$$;

-- Worked less than half_day_threshold_minutes (4 h) = half day, otherwise present.
create or replace function public.check_out(_note text default null)
returns public.attendance language plpgsql security definer set search_path = public as $$
declare
  v_emp  public.employees;
  s      public.company_settings := public.settings();
  v_now  timestamptz := now();
  v_row  public.attendance;
  v_mins numeric;
begin
  select * into v_emp from public.employees where id = public.current_employee_id();
  if not found then raise exception 'No employee profile is linked to this account'; end if;

  select * into v_row from public.attendance
   where employee_id = v_emp.id and attendance_date = public.local_today(v_emp.region_id)
   for update;
  if not found or v_row.check_in is null then raise exception 'You have not checked in today'; end if;
  if v_row.check_out is not null then raise exception 'You have already checked out today'; end if;

  v_mins := extract(epoch from (v_now - v_row.check_in)) / 60;

  update public.attendance
     set check_out = v_now,
         status = case when v_mins < s.half_day_threshold_minutes then 'half_day' else 'present' end::public.attendance_status,
         note = coalesce(_note, note)
   where id = v_row.id
  returning * into v_row;

  return v_row;
end;
$$;

-- Missed punch / correction (within regularization_window_days working days)
create or replace function public.request_regularization(
  _date date, _check_in timestamptz, _check_out timestamptz, _reason text,
  _status public.attendance_status default 'present'
) returns public.attendance_regularizations language plpgsql security definer set search_path = public as $$
declare
  v_emp public.employees;
  v_row public.attendance_regularizations;
  v_today date;
begin
  select * into v_emp from public.employees where id = public.current_employee_id();
  if not found then raise exception 'No employee profile is linked to this account'; end if;
  v_today := public.local_today(v_emp.region_id);
  if _date > v_today then raise exception 'Cannot regularize a future date'; end if;
  if public.count_working_days(_date + 1, v_today, v_emp.region_id)
       > (select regularization_window_days from public.company_settings where id = 1) then
    raise exception 'Attendance must be regularized within % working days', (select regularization_window_days from public.company_settings where id = 1);
  end if;
  if _status not in ('present','half_day') then raise exception 'Only present or half day can be requested'; end if;
  insert into public.attendance_regularizations (employee_id, attendance_date, check_in, check_out, requested_status, reason)
  values (v_emp.id, _date, _check_in, _check_out, _status, _reason)
  returning * into v_row;
  return v_row;
end;
$$;

create or replace function public.review_regularization(_id uuid, _approve boolean, _note text default null)
returns public.attendance_regularizations language plpgsql security definer set search_path = public as $$
declare v_row public.attendance_regularizations;
begin
  select * into v_row from public.attendance_regularizations where id = _id for update;
  if not found then raise exception 'Request not found'; end if;
  if v_row.status <> 'pending' then raise exception 'This request is already %', v_row.status; end if;
  if not (public.is_hr_admin() or public.is_manager_of(v_row.employee_id)) then
    raise exception 'You are not allowed to review this request' using errcode = '42501';
  end if;
  if v_row.employee_id = public.current_employee_id() and not public.has_role('super_admin') then
    raise exception 'You cannot review your own request';
  end if;

  update public.attendance_regularizations
     set status = case when _approve then 'approved' else 'rejected' end::public.request_status,
         reviewed_by = public.current_employee_id(), reviewed_at = now(), review_note = _note
   where id = _id
  returning * into v_row;

  if _approve then
    insert into public.attendance (employee_id, attendance_date, check_in, check_out, status, source, note)
    values (v_row.employee_id, v_row.attendance_date, v_row.check_in, v_row.check_out,
            v_row.requested_status, 'regularized', v_row.reason)
    on conflict (employee_id, attendance_date) do update
       set check_in  = coalesce(excluded.check_in,  public.attendance.check_in),
           check_out = coalesce(excluded.check_out, public.attendance.check_out),
           status    = excluded.status,
           is_late   = false,
           source    = 'regularized',
           note      = excluded.note;
  end if;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------
-- Salary structure
-- ---------------------------------------------------------------------
-- Auto split from annual gross: Basic = 50% of gross, HRA = 40% of Basic, Special = remainder.
create or replace function public.salary_auto_split()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  s public.company_settings := public.settings();
  g numeric;
begin
  if new.auto_split and new.annual_gross is not null then
    g := round(new.annual_gross / 12, 2);
    new.basic             := round(g * s.basic_pct_of_gross / 100);
    new.hra               := round(new.basic * s.hra_pct_of_basic / 100);
    new.conveyance        := 0;
    new.medical           := 0;
    new.other_allowance   := 0;
    new.special_allowance := g - new.basic - new.hra;
  elsif new.annual_gross is null then
    new.annual_gross := (new.basic + new.hra + new.conveyance + new.medical + new.special_allowance + new.other_allowance) * 12;
  end if;
  return new;
end;
$$;
create trigger salary_auto_split
  before insert or update on public.salary_structures
  for each row execute function public.salary_auto_split();

-- Full-month breakup incl. statutory and employer cost (the "Salary Structure" sheet)
create or replace function public.salary_breakup(_structure_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  ss  public.salary_structures;
  r   public.regions;
  s   public.company_settings := public.settings();
  pf_e numeric := 0; pf_r numeric := 0; esi_e numeric := 0; esi_r numeric := 0; pt numeric := 0;
begin
  select * into ss from public.salary_structures where id = _structure_id;
  if not found then raise exception 'Salary structure not found'; end if;
  if not (public.is_payroll_admin() or ss.employee_id = public.current_employee_id()) then
    raise exception 'Permission denied' using errcode = '42501';
  end if;
  select * into r from public.regions where id = public.employee_region_id(ss.employee_id);
  if r.indian_statutory then
    if ss.pf_applicable then
      pf_e := round(least(ss.basic, s.pf_wage_ceiling) * s.pf_employee_rate / 100);
      pf_r := round(least(ss.basic, s.pf_wage_ceiling) * s.pf_employer_rate / 100);
    end if;
    if ss.esi_applicable and ss.gross_monthly <= s.esi_wage_limit then
      esi_e := ceil(ss.gross_monthly * s.esi_employee_rate / 100);
      esi_r := ceil(ss.gross_monthly * s.esi_employer_rate / 100);
    end if;
    if ss.pt_applicable and s.pt_amount > 0 and ss.gross_monthly >= s.pt_min_gross then
      pt := s.pt_amount;
    end if;
  end if;
  return jsonb_build_object(
    'currency', r.currency,
    'annual_gross', ss.annual_gross, 'monthly_gross', ss.gross_monthly,
    'basic', ss.basic, 'hra', ss.hra, 'conveyance', ss.conveyance, 'medical', ss.medical,
    'special_allowance', ss.special_allowance, 'other_allowance', ss.other_allowance,
    'employee_pf', pf_e, 'employee_esi', esi_e, 'professional_tax', pt, 'tds', ss.tds_monthly,
    'net_take_home', ss.gross_monthly - pf_e - esi_e - pt - ss.tds_monthly,
    'employer_pf', pf_r, 'employer_esi', esi_r,
    'monthly_ctc', ss.gross_monthly + pf_r + esi_r,
    'annual_ctc', (ss.gross_monthly + pf_r + esi_r) * 12);
end;
$$;

-- ---------------------------------------------------------------------
-- Reimbursements
-- ---------------------------------------------------------------------
-- Policy limit + late-submission flag (HR Settings rates)
create or replace function public.expense_policy_check()
returns trigger language plpgsql security definer set search_path = public as $$
declare s public.company_settings := public.settings();
begin
  new.policy_limit := case new.category
    when 'Local Travel' then
      case new.vehicle_mode
        when 'Two-wheeler'  then round(coalesce(new.km, 0) * s.two_wheeler_rate_per_km, 2)
        when 'Four-wheeler' then round(coalesce(new.km, 0) * s.four_wheeler_rate_per_km, 2)
        else null end
    when 'Outstation DA' then coalesce(new.quantity, 1) * s.outstation_da_per_day
    when 'Hotel'         then coalesce(new.quantity, 1) * s.hotel_limit_per_night
    when 'Mobile / Internet' then s.mobile_internet_cap
    else null end;
  new.late_submission := (coalesce(new.created_at, now())::date - new.expense_date) > s.claim_window_days;
  return new;
end;
$$;
create trigger expense_policy_check
  before insert or update of category, vehicle_mode, km, quantity, amount, expense_date on public.expense_claims
  for each row execute function public.expense_policy_check();

-- Approve (amount defaults to min(claimed, policy limit)) — paid with the next payroll.
create or replace function public.review_expense(
  _claim_id uuid, _approve boolean, _note text default null, _approved_amount numeric default null
) returns public.expense_claims language plpgsql security definer set search_path = public as $$
declare
  v_claim public.expense_claims;
  v_me    uuid := public.current_employee_id();
  v_today date;
begin
  select * into v_claim from public.expense_claims where id = _claim_id for update;
  if not found then raise exception 'Expense claim not found'; end if;
  if v_claim.status <> 'pending' then raise exception 'This claim is already %', v_claim.status; end if;
  if not (public.is_payroll_admin() or public.is_manager_of(v_claim.employee_id)) then
    raise exception 'You are not allowed to review this claim' using errcode = '42501';
  end if;
  if v_claim.employee_id = v_me and not public.has_role('super_admin') then
    raise exception 'You cannot review your own claim';
  end if;
  if _approve and v_claim.late_submission and not public.is_payroll_admin() then
    raise exception 'This claim was submitted after the claim window and needs HR / Accounts approval';
  end if;
  v_today := public.local_today(public.employee_region_id(v_claim.employee_id));

  update public.expense_claims
     set status          = case when _approve then 'approved' else 'rejected' end::public.expense_status,
         approved_amount = case when _approve
                                then coalesce(_approved_amount, least(amount, coalesce(policy_limit, amount))) end,
         pay_month       = case when _approve then extract(month from v_today)::smallint end,
         pay_year        = case when _approve then extract(year  from v_today)::smallint end,
         reviewed_by     = v_me,
         reviewed_at     = now(),
         review_note     = _note
   where id = _claim_id
  returning * into v_claim;
  return v_claim;
end;
$$;

-- For claims paid outside payroll
create or replace function public.mark_expense_paid(_claim_id uuid)
returns public.expense_claims language plpgsql security definer set search_path = public as $$
declare v_claim public.expense_claims;
begin
  perform public.assert_role(array['super_admin','accounts']::public.app_role[]);
  update public.expense_claims
     set status = 'paid', paid_at = now()
   where id = _claim_id and status = 'approved'
  returning * into v_claim;
  if not found then raise exception 'Claim not found or not approved'; end if;
  return v_claim;
end;
$$;

-- ---------------------------------------------------------------------
-- Payroll
-- ---------------------------------------------------------------------
-- Generates (or regenerates) draft payslips for a month.
-- LOP = approved unpaid leave + 'absent' days + 0.5 x 'half_day' days
--       + 0.5 per N late marks (+ unmarked working days if strict_attendance).
-- Each component is pro-rated by paid days / calendar days (LOP per day = gross / days in month).
-- PF / ESIC / PT only for regions with indian_statutory. Approved reimbursements are added to net pay.
create or replace function public.generate_payroll(_month int, _year int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s          public.company_settings := public.settings();
  v_run      public.payroll_runs;
  v_start    date;
  v_end      date;
  v_total    numeric;
  e          record;
  ss         public.salary_structures;
  v_from     date;
  v_to       date;
  v_employed numeric;
  v_working  numeric;
  v_lwp      numeric;
  v_absent   numeric;
  v_late     int;
  v_missing  numeric;
  v_lop      numeric;
  v_paid     numeric;
  f          numeric;
  v_basic    numeric;
  v_earn     jsonb;
  v_ded      jsonb;
  v_emp_c    jsonb;
  v_gross    numeric;
  v_tot_ded  numeric;
  v_reimb    numeric;
  v_emp_cost numeric;
  v_esi_ok   boolean;
  v_skipped  jsonb := '[]';
  v_count    int := 0;
begin
  perform public.assert_role(array['super_admin','hr','accounts']::public.app_role[]);
  if _month not between 1 and 12 then raise exception 'Invalid month'; end if;

  v_start := make_date(_year, _month, 1);
  v_end   := (v_start + interval '1 month' - interval '1 day')::date;
  v_total := extract(day from v_end);

  select * into v_run from public.payroll_runs where month = _month and year = _year for update;
  if found then
    if v_run.status <> 'draft' then
      raise exception 'Payroll for %/% is already % and cannot be regenerated', _month, _year, v_run.status;
    end if;
    delete from public.payslips where payroll_run_id = v_run.id;
    update public.expense_claims set payroll_run_id = null where payroll_run_id = v_run.id;
  else
    insert into public.payroll_runs (month, year) values (_month, _year) returning * into v_run;
  end if;

  for e in
    select emp.id, emp.emp_code, emp.full_name, emp.email, emp.date_of_joining, emp.date_of_exit,
           emp.region_id, r.currency, r.indian_statutory, r.name as region_name,
           d.name  as department_name,
           g.title as designation_title,
           sn.pan_number, sn.uan_number, sn.esi_number,
           sn.bank_name, sn.bank_account_number, sn.bank_ifsc
    from public.employees emp
    join public.regions r on r.id = emp.region_id
    left join public.departments        d  on d.id  = emp.department_id
    left join public.designations       g  on g.id  = emp.designation_id
    left join public.employee_sensitive sn on sn.employee_id = emp.id
    where emp.date_of_joining <= v_end
      and (emp.date_of_exit is null or emp.date_of_exit >= v_start)
      and (emp.status in ('active','on_notice') or emp.date_of_exit is not null)
    order by emp.emp_code
  loop
    select * into ss from public.salary_structures
     where employee_id = e.id and effective_from <= v_end
     order by effective_from desc limit 1;
    if not found then
      v_skipped := v_skipped || jsonb_build_object(
        'employee_id', e.id, 'emp_code', e.emp_code, 'name', e.full_name, 'reason', 'No salary structure');
      continue;
    end if;

    v_from     := greatest(v_start, e.date_of_joining);
    v_to       := least(v_end, coalesce(e.date_of_exit, v_end));
    v_employed := (v_to - v_from) + 1;
    v_working  := public.count_working_days(v_from, v_to, e.region_id);

    -- Approved unpaid leave inside the employment window
    select coalesce(sum(case when l.is_half_day then 0.5
                             else public.count_working_days(greatest(l.start_date, v_from), least(l.end_date, v_to), e.region_id)
                        end), 0)
      into v_lwp
      from public.leave_requests l
      join public.leave_types t on t.id = l.leave_type_id
     where l.employee_id = e.id and l.status = 'approved' and not t.is_paid
       and l.start_date <= v_to and l.end_date >= v_from;

    -- Absent / half-day attendance on working days not covered by approved leave
    select coalesce(sum(case when a.status = 'absent' then 1 else 0.5 end), 0)
      into v_absent
      from public.attendance a
     where a.employee_id = e.id
       and a.attendance_date between v_from and v_to
       and a.status in ('absent','half_day')
       and public.is_working_day(a.attendance_date, e.region_id)
       and not exists (select 1 from public.leave_requests l
                        where l.employee_id = e.id and l.status = 'approved'
                          and a.attendance_date between l.start_date and l.end_date);

    -- Late marks: every N late arrivals = half day
    select count(*) into v_late from public.attendance a
     where a.employee_id = e.id and a.is_late and a.attendance_date between v_from and v_to;

    v_missing := 0;
    if s.strict_attendance then
      select count(*) into v_missing
        from generate_series(v_from, least(v_to, public.local_today(e.region_id) - 1), interval '1 day') as g(d)
       where public.is_working_day(g.d::date, e.region_id)
         and not exists (select 1 from public.attendance a
                          where a.employee_id = e.id and a.attendance_date = g.d::date)
         and not exists (select 1 from public.leave_requests l
                          where l.employee_id = e.id and l.status = 'approved'
                            and g.d::date between l.start_date and l.end_date);
    end if;

    v_lop  := least(v_lwp + v_absent + v_missing
                    + floor(v_late::numeric / greatest(s.late_marks_per_half_day, 1)) * 0.5,
                    v_employed);
    v_paid := v_employed - v_lop;
    f      := v_paid / v_total;

    -- Earnings
    v_basic := round(ss.basic * f);
    select coalesce(jsonb_agg(x), '[]') into v_earn
      from jsonb_array_elements(jsonb_build_array(
             jsonb_build_object('code','basic',      'label','Basic',                'amount', v_basic),
             jsonb_build_object('code','hra',        'label','House Rent Allowance', 'amount', round(ss.hra * f)),
             jsonb_build_object('code','conveyance', 'label','Conveyance Allowance', 'amount', round(ss.conveyance * f)),
             jsonb_build_object('code','medical',    'label','Medical Allowance',    'amount', round(ss.medical * f)),
             jsonb_build_object('code','special',    'label','Special Allowance',    'amount', round(ss.special_allowance * f)),
             jsonb_build_object('code','other',      'label','Other Allowance',      'amount', round(ss.other_allowance * f))
           )) x
     where (x ->> 'amount')::numeric > 0;

    select v_earn || coalesce(jsonb_agg(jsonb_build_object('code','adjustment','label',a.label,'amount',a.amount)
                                        order by a.created_at), '[]')
      into v_earn
      from public.payroll_adjustments a
     where a.employee_id = e.id and a.month = _month and a.year = _year and a.type = 'earning';

    select coalesce(sum((x ->> 'amount')::numeric), 0) into v_gross from jsonb_array_elements(v_earn) x;

    -- Deductions & employer contributions
    v_esi_ok := e.indian_statutory and ss.esi_applicable and ss.gross_monthly <= s.esi_wage_limit;
    select coalesce(jsonb_agg(x), '[]') into v_ded
      from jsonb_array_elements(jsonb_build_array(
             jsonb_build_object('code','pf', 'label','Provident Fund',
               'amount', case when e.indian_statutory and ss.pf_applicable
                              then round(least(v_basic, s.pf_wage_ceiling) * s.pf_employee_rate / 100) else 0 end),
             jsonb_build_object('code','esi','label','ESIC',
               'amount', case when v_esi_ok then ceil(v_gross * s.esi_employee_rate / 100) else 0 end),
             jsonb_build_object('code','pt', 'label','Professional Tax',
               'amount', case when e.indian_statutory and ss.pt_applicable and s.pt_amount > 0
                               and v_paid > 0 and v_gross >= s.pt_min_gross
                              then s.pt_amount else 0 end),
             jsonb_build_object('code','tds','label','Income Tax (TDS)',
               'amount', case when v_paid > 0 then ss.tds_monthly else 0 end)
           )) x
     where (x ->> 'amount')::numeric > 0;

    select v_ded || coalesce(jsonb_agg(jsonb_build_object('code','adjustment','label',a.label,'amount',a.amount)
                                       order by a.created_at), '[]')
      into v_ded
      from public.payroll_adjustments a
     where a.employee_id = e.id and a.month = _month and a.year = _year and a.type = 'deduction';

    select coalesce(sum((x ->> 'amount')::numeric), 0) into v_tot_ded from jsonb_array_elements(v_ded) x;

    select coalesce(jsonb_agg(x), '[]') into v_emp_c
      from jsonb_array_elements(jsonb_build_array(
             jsonb_build_object('code','pf', 'label','Employer PF',
               'amount', case when e.indian_statutory and ss.pf_applicable
                              then round(least(v_basic, s.pf_wage_ceiling) * s.pf_employer_rate / 100) else 0 end),
             jsonb_build_object('code','esi','label','Employer ESIC',
               'amount', case when v_esi_ok then ceil(v_gross * s.esi_employer_rate / 100) else 0 end)
           )) x
     where (x ->> 'amount')::numeric > 0;
    select v_gross + coalesce(sum((x ->> 'amount')::numeric), 0) into v_emp_cost from jsonb_array_elements(v_emp_c) x;

    -- Approved reimbursements due up to this month
    with c as (
      update public.expense_claims
         set payroll_run_id = v_run.id
       where employee_id = e.id and status = 'approved' and payroll_run_id is null
         and (pay_year, pay_month) <= (_year, _month)
      returning approved_amount
    )
    select coalesce(sum(approved_amount), 0) into v_reimb from c;

    insert into public.payslips (
      payroll_run_id, employee_id, month, year, currency, total_days, working_days, paid_days, lop_days, late_marks,
      employee_snapshot, earnings, deductions, employer_contributions,
      gross_earnings, total_deductions, reimbursements, net_pay, employer_cost)
    values (
      v_run.id, e.id, _month, _year, e.currency, v_total, v_working, v_paid, v_lop, v_late,
      jsonb_build_object(
        'name', e.full_name, 'emp_code', e.emp_code, 'email', e.email, 'region', e.region_name,
        'department', e.department_name, 'designation', e.designation_title,
        'date_of_joining', e.date_of_joining, 'pan', e.pan_number, 'uan', e.uan_number,
        'esi_number', e.esi_number, 'bank_name', e.bank_name,
        'bank_account_number', e.bank_account_number, 'bank_ifsc', e.bank_ifsc,
        'annual_gross', ss.annual_gross, 'gross_monthly', ss.gross_monthly),
      v_earn, v_ded, v_emp_c, v_gross, v_tot_ded, v_reimb, v_gross - v_tot_ded + v_reimb, v_emp_cost);

    v_count := v_count + 1;
  end loop;

  update public.payroll_runs r
     set employee_count       = t.cnt,
         total_gross          = t.gross,
         total_deductions     = t.ded,
         total_reimbursements = t.reimb,
         total_net            = t.net,
         total_employer_cost  = t.cost,
         generated_by         = auth.uid(),
         generated_at         = now()
    from (select count(*) cnt,
                 coalesce(sum(gross_earnings), 0)   gross,
                 coalesce(sum(total_deductions), 0) ded,
                 coalesce(sum(reimbursements), 0)   reimb,
                 coalesce(sum(net_pay), 0)          net,
                 coalesce(sum(employer_cost), 0)    cost
            from public.payslips where payroll_run_id = v_run.id) t
   where r.id = v_run.id;

  return jsonb_build_object('payroll_run_id', v_run.id, 'payslips_generated', v_count, 'skipped', v_skipped);
end;
$$;

create or replace function public.approve_payroll(_run_id uuid)
returns public.payroll_runs language plpgsql security definer set search_path = public as $$
declare v_run public.payroll_runs;
begin
  perform public.assert_role(array['super_admin','hr','accounts']::public.app_role[]);
  update public.payroll_runs
     set status = 'approved', approved_by = auth.uid(), approved_at = now()
   where id = _run_id and status = 'draft'
  returning * into v_run;
  if not found then raise exception 'Payroll run not found or not in draft'; end if;
  return v_run;
end;
$$;

create or replace function public.mark_payroll_paid(_run_id uuid)
returns public.payroll_runs language plpgsql security definer set search_path = public as $$
declare v_run public.payroll_runs;
begin
  perform public.assert_role(array['super_admin','accounts']::public.app_role[]);
  update public.payroll_runs
     set status = 'paid', paid_at = now()
   where id = _run_id and status = 'approved'
  returning * into v_run;
  if not found then raise exception 'Payroll run not found or not approved'; end if;
  update public.expense_claims set status = 'paid', paid_at = now()
   where payroll_run_id = _run_id and status = 'approved';
  return v_run;
end;
$$;

-- Super admin only: send an approved (not yet paid) run back to draft for corrections.
create or replace function public.reopen_payroll(_run_id uuid)
returns public.payroll_runs language plpgsql security definer set search_path = public as $$
declare v_run public.payroll_runs;
begin
  perform public.assert_role(array['super_admin']::public.app_role[]);
  update public.payroll_runs
     set status = 'draft', approved_by = null, approved_at = null
   where id = _run_id and status = 'approved'
  returning * into v_run;
  if not found then raise exception 'Payroll run not found or not in approved state'; end if;
  return v_run;
end;
$$;

-- Used by the payslips RLS policy (employees cannot read payroll_runs directly).
create or replace function public.is_payroll_released(_run_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.payroll_runs where id = _run_id and status in ('approved','paid'));
$$;

-- Approved / paid payslips are frozen (only pdf_path / emailed_at may change).
create or replace function public.protect_finalized_payslips()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_status public.payroll_status;
begin
  select status into v_status from public.payroll_runs
   where id = coalesce(old.payroll_run_id, new.payroll_run_id);
  if v_status in ('approved','paid') then
    if tg_op = 'DELETE'
       or new.earnings       is distinct from old.earnings
       or new.deductions     is distinct from old.deductions
       or new.net_pay        is distinct from old.net_pay
       or new.paid_days      is distinct from old.paid_days
       or new.employee_id    is distinct from old.employee_id
       or new.payroll_run_id is distinct from old.payroll_run_id then
      raise exception 'Payslips of an % payroll run cannot be modified', v_status;
    end if;
  end if;
  return coalesce(new, old);
end;
$$;
create trigger protect_finalized_payslips
  before update or delete on public.payslips
  for each row execute function public.protect_finalized_payslips();

create or replace function public.protect_finalized_payroll_run()
returns trigger language plpgsql as $$
begin
  if old.status <> 'draft' then
    raise exception 'Only draft payroll runs can be deleted';
  end if;
  return old;
end;
$$;
create trigger protect_finalized_payroll_run
  before delete on public.payroll_runs
  for each row execute function public.protect_finalized_payroll_run();
