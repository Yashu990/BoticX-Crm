-- Fix / check the demo logins. Run in Supabase -> SQL Editor -> New query -> Run.
update auth.users
   set encrypted_password = extensions.crypt('Demo@1234', extensions.gen_salt('bf')),
       email_confirmed_at = coalesce(email_confirmed_at, now()),
       banned_until = null,
       updated_at = now()
 where email like '%@boticx.demo';

select u.email,
       u.email_confirmed_at is not null                                        as confirmed,
       u.encrypted_password = extensions.crypt('Demo@1234', u.encrypted_password) as password_ok,
       (select count(*) from auth.identities i where i.user_id = u.id)          as identities,
       (select emp_code from public.employees e where e.user_id = u.id)         as emp_code
from auth.users u
where u.email like '%@boticx.demo'
union all
select 'NO DEMO USERS IN THIS PROJECT - run 03_demo_accounts.sql first', null, null, null, null
where not exists (select 1 from auth.users where email like '%@boticx.demo');
