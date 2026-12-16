-- =====================================================================
-- BoticX Labs Office CRM: demo accounts (one per role) for trying the app.
-- Run AFTER 01_database.sql, in Supabase -> SQL Editor -> New query -> Run.
-- Safe to run again: existing demo logins are skipped.
--
-- Every demo login uses the password:  Demo@1234
--   director@boticx.demo   Super admin (Director)
--   hr@boticx.demo         HR
--   accounts@boticx.demo   Accounts
--   manager@boticx.demo    Manager (the two employees below report to them)
--   employee@boticx.demo   Employee (India)
--   nepal@boticx.demo      Employee (Nepal)
--
-- To remove them later, run the block at the bottom of this file.
-- =====================================================================

begin;

-- Designations used by the demo staff
insert into public.designations (title, department_id)
select v.title, d.id
from (values ('Director', 'Management'), ('HR Executive', 'HR & Admin'), ('Accountant', 'Finance'),
             ('Sales Manager', 'Sales'), ('Sales Executive', 'Sales'), ('Software Developer', 'Technology')) v(title, dept)
join public.departments d on d.name = v.dept
on conflict (title, department_id) do nothing;

do $demo$
declare
  r      record;
  v_uid  uuid;
  v_emp  uuid;
  v_mgr  uuid;
begin
  for r in
    select * from (values
      -- email,                 first,  last,        gender,   region, dept,         designation,          role,          annual_gross, reports_to_manager, sort
      ('director@boticx.demo', 'Demo', 'Director',  'male',   'IN', 'Management', 'Director',           'super_admin', 1800000, false, 1),
      ('hr@boticx.demo',       'Demo', 'HR',        'female', 'IN', 'HR & Admin', 'HR Executive',       'hr',           600000, false, 2),
      ('accounts@boticx.demo', 'Demo', 'Accounts',  'male',   'IN', 'Finance',    'Accountant',         'accounts',     540000, false, 3),
      ('manager@boticx.demo',  'Demo', 'Manager',   'female', 'IN', 'Sales',      'Sales Manager',      'manager',      900000, false, 4),
      ('employee@boticx.demo', 'Demo', 'Employee',  'male',   'IN', 'Sales',      'Sales Executive',    'employee',     240000, true,  5),
      ('nepal@boticx.demo',    'Demo', 'Nepal',     'female', 'NP', 'Technology', 'Software Developer', 'employee',     480000, true,  6)
    ) t(email, first_name, last_name, gender, region, dept, designation, role, annual_gross, reports, sort)
    order by sort
  loop
    if exists (select 1 from auth.users where lower(email) = r.email) then
      raise notice 'Skipped % (already exists)', r.email;
      continue;
    end if;

    select id into v_mgr from public.employees where lower(email) = 'manager@boticx.demo';

    -- Employee record (emp code, leave balances and joining checklist are created automatically)
    insert into public.employees
      (first_name, last_name, email, gender, date_of_joining, confirmation_date,
       region_id, department_id, designation_id, reporting_manager_id, phone, work_location)
    values
      (r.first_name, r.last_name, r.email, r.gender::public.gender, date '2025-04-01', date '2025-10-01',
       (select id from public.regions where code = r.region),
       (select id from public.departments where name = r.dept),
       (select g.id from public.designations g join public.departments d on d.id = g.department_id
         where g.title = r.designation and d.name = r.dept),
       case when r.reports then v_mgr end,
       '+91 90000 0000' || r.sort, case when r.region = 'NP' then 'Kathmandu' else 'Ghaziabad' end)
    on conflict do nothing
    returning id into v_emp;
    if v_emp is null then
      select id into v_emp from public.employees where lower(email) = r.email;
    end if;

    -- Salary (auto split: Basic 50%, HRA 40% of Basic, rest Special)
    insert into public.salary_structures (employee_id, effective_from, annual_gross)
    values (v_emp, date '2025-04-01', r.annual_gross)
    on conflict (employee_id, effective_from) do nothing;

    -- Login (email + password, already confirmed)
    v_uid := gen_random_uuid();
    insert into auth.users
      (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
       raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
       confirmation_token, recovery_token, email_change_token_new, email_change)
    values
      ('00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated', r.email,
       extensions.crypt('Demo@1234', extensions.gen_salt('bf')), now(),
       '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', r.first_name || ' ' || r.last_name),
       now(), now(), '', '', '', '');

    insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), v_uid, v_uid::text, 'email',
            jsonb_build_object('sub', v_uid::text, 'email', r.email, 'email_verified', true),
            now(), now(), now());

    -- Make sure the login is linked, then give the role
    update public.employees set user_id = v_uid where id = v_emp and user_id is null;
    insert into public.user_roles (user_id, role) values (v_uid, 'employee'), (v_uid, r.role::public.app_role)
    on conflict do nothing;

    raise notice 'Created %', r.email;
  end loop;
end
$demo$;

commit;

-- Check: the demo accounts and their roles
select e.emp_code, e.full_name, e.email, string_agg(ur.role::text, ', ' order by ur.role) as roles
from public.employees e
left join public.user_roles ur on ur.user_id = e.user_id
where e.email like '%@boticx.demo'
group by e.emp_code, e.full_name, e.email
order by e.emp_code;

-- ---------------------------------------------------------------------
-- To DELETE all demo accounts later, run only these lines:
--
-- delete from public.salary_structures where employee_id in (select id from public.employees where email like '%@boticx.demo');
-- delete from public.employees where email like '%@boticx.demo';
-- delete from auth.users where email like '%@boticx.demo';
-- ---------------------------------------------------------------------
