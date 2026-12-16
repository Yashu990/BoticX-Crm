-- =====================================================================
-- BoticX Labs Office CRM: make your login the super admin
--
-- 1. Supabase Dashboard -> Authentication -> Users -> Add user -> Create new user
--    (your email + a password, tick "Auto Confirm User").
-- 2. Edit the four values below (email must match step 1).
-- 3. SQL Editor -> paste this file -> Run.  Safe to run again.
-- =====================================================================

do $$
declare
  v_email      text := 'you@example.com';   -- <-- your login email
  v_first_name text := 'Your';              -- <-- first name
  v_last_name  text := 'Name';              -- <-- last name
  v_joined     date := date '2024-01-01';   -- <-- date of joining
  v_user_id    uuid;
  v_emp_id     uuid;
begin
  if v_email = 'you@example.com' then
    raise exception 'Edit v_email (and your name) at the top of this file first.';
  end if;

  select id into v_user_id from auth.users where lower(email) = lower(v_email);
  if v_user_id is null then
    raise exception 'No login found for %. Create it first: Authentication -> Users -> Add user.', v_email;
  end if;

  select id into v_emp_id from public.employees where lower(email) = lower(v_email);
  if v_emp_id is null then
    -- emp_code (BTX-001...), probation date, leave balances, joining checklist
    -- and the link to the login are all filled in automatically.
    insert into public.employees (first_name, last_name, email, date_of_joining, region_id)
    select v_first_name, v_last_name, lower(v_email), v_joined, id
      from public.regions where code = 'IN'
    returning id into v_emp_id;
  end if;

  update public.employees set user_id = v_user_id where id = v_emp_id and user_id is null;

  insert into public.user_roles (user_id, role) values (v_user_id, 'super_admin'), (v_user_id, 'employee')
  on conflict do nothing;

  raise notice 'Done: % is super admin (employee %).', v_email, (select emp_code from public.employees where id = v_emp_id);
end
$$;

-- Check: should show your row with roles {employee,super_admin}
select e.emp_code, e.full_name, e.email, array_agg(r.role order by r.role) as roles
from public.employees e
join public.user_roles r on r.user_id = e.user_id
group by e.emp_code, e.full_name, e.email;
