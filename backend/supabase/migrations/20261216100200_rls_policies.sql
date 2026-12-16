-- =====================================================================
-- BoticX Labs Office CRM — 4/5 Row Level Security + grants
--
-- Access model
--   super_admin : everything (Director)
--   hr          : people, leave, attendance, payroll, office data, policies
--   accounts    : payroll, salary, expenses, bank details, FnF, compliance, budget
--   manager     : any employee with reportees sees/approves direct reportees
--   employee    : own data + company directory, holidays, announcements, approved policies
-- Workflow changes go through the SECURITY DEFINER RPCs, not direct table writes.
-- =====================================================================

do $$
declare t text;
begin
  foreach t in array array[
    'company_settings','regions','departments','designations','employees','employee_sensitive','user_roles',
    'employee_documents','holidays','leave_types','leave_balances','leave_requests','comp_off_credits',
    'attendance','attendance_regularizations','salary_structures','payroll_runs','payroll_adjustments',
    'payslips','expense_claims','kra_rating_bands','kra_reviews','kra_items','pips','checklist_templates',
    'employee_checklist_items','employee_exits','insurance_policies','announcements','assets',
    'letter_templates','issued_letters','policy_documents','policy_acknowledgements','compliance_items',
    'budgets','audit_logs'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Helper: can the caller see an employee's personal records (self, manager, HR)?
create or replace function public.can_see_employee(_employee_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select _employee_id = public.current_employee_id()
      or public.is_manager_of(_employee_id)
      or public.is_hr_admin();
$$;

create or replace function public.can_see_kra(_review_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.kra_reviews r
                  where r.id = _review_id and public.can_see_employee(r.employee_id));
$$;

-- ---------------------------------------------------------------------
-- Reference data: readable by everyone logged in, managed by HR
-- ---------------------------------------------------------------------
create policy "read company settings"   on public.company_settings for select to authenticated using (true);
create policy "hr updates settings"     on public.company_settings for update to authenticated
  using (public.is_hr_admin()) with check (public.is_hr_admin());

do $$
declare t text;
begin
  foreach t in array array['regions','departments','designations','holidays','leave_types','kra_rating_bands','checklist_templates'] loop
    execute format('create policy "read %1$s" on public.%1$I for select to authenticated using (true)', t);
    execute format('create policy "hr manages %1$s" on public.%1$I for all to authenticated
                      using (public.is_hr_admin()) with check (public.is_hr_admin())', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Employees
-- ---------------------------------------------------------------------
create policy "read employee directory" on public.employees for select to authenticated using (true);
create policy "hr manages employees"    on public.employees for all to authenticated
  using (public.is_hr_admin()) with check (public.is_hr_admin());

create policy "read own or as hr/accounts" on public.employee_sensitive for select to authenticated
  using (employee_id = public.current_employee_id() or public.is_payroll_admin());
create policy "hr manages sensitive info"  on public.employee_sensitive for all to authenticated
  using (public.is_hr_admin()) with check (public.is_hr_admin());

-- Roles: super_admin manages all; HR can grant/revoke manager/accounts/employee only.
create policy "read own roles or as hr" on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.is_hr_admin());
create policy "super admin manages roles" on public.user_roles for all to authenticated
  using (public.has_role('super_admin')) with check (public.has_role('super_admin'));
create policy "hr grants basic roles" on public.user_roles for insert to authenticated
  with check (public.has_role('hr') and role in ('manager','accounts','employee'));
create policy "hr revokes basic roles" on public.user_roles for delete to authenticated
  using (public.has_role('hr') and role in ('manager','accounts','employee'));

create policy "read own documents or as hr" on public.employee_documents for select to authenticated
  using (employee_id = public.current_employee_id() or public.is_hr_admin());
create policy "upload own documents" on public.employee_documents for insert to authenticated
  with check ((employee_id = public.current_employee_id() and not verified) or public.is_hr_admin());
create policy "hr manages documents" on public.employee_documents for all to authenticated
  using (public.is_hr_admin()) with check (public.is_hr_admin());

-- ---------------------------------------------------------------------
-- Leave, comp off & attendance (employee writes go through RPCs)
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['leave_balances','leave_requests','comp_off_credits','attendance','attendance_regularizations'] loop
    execute format('create policy "read own/team %1$s" on public.%1$I for select to authenticated
                      using (public.can_see_employee(employee_id))', t);
    execute format('create policy "hr manages %1$s" on public.%1$I for all to authenticated
                      using (public.is_hr_admin()) with check (public.is_hr_admin())', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Payroll
-- ---------------------------------------------------------------------
create policy "read own salary or as payroll admin" on public.salary_structures for select to authenticated
  using (employee_id = public.current_employee_id() or public.is_payroll_admin());
create policy "payroll admin manages salary" on public.salary_structures for all to authenticated
  using (public.is_payroll_admin()) with check (public.is_payroll_admin());

create policy "payroll admin reads runs" on public.payroll_runs for select to authenticated
  using (public.is_payroll_admin());
create policy "payroll admin deletes draft runs" on public.payroll_runs for delete to authenticated
  using (public.is_payroll_admin());
create policy "payroll admin edits run notes" on public.payroll_runs for update to authenticated
  using (public.is_payroll_admin()) with check (public.is_payroll_admin());

create policy "payroll admin manages adjustments" on public.payroll_adjustments for all to authenticated
  using (public.is_payroll_admin()) with check (public.is_payroll_admin());

-- Employees only see payslips once the run is approved.
create policy "read own released payslips or as payroll admin" on public.payslips for select to authenticated
  using (
    public.is_payroll_admin()
    or (employee_id = public.current_employee_id() and public.is_payroll_released(payroll_run_id))
  );

-- ---------------------------------------------------------------------
-- Reimbursements
-- ---------------------------------------------------------------------
create policy "read own/team expense claims" on public.expense_claims for select to authenticated
  using (employee_id = public.current_employee_id() or public.is_manager_of(employee_id) or public.is_payroll_admin());
create policy "submit own expense claim" on public.expense_claims for insert to authenticated
  with check (employee_id = public.current_employee_id() and status = 'pending'
              and reviewed_by is null and reviewed_at is null and paid_at is null
              and approved_amount is null and payroll_run_id is null and pay_month is null);
create policy "edit own pending expense claim" on public.expense_claims for update to authenticated
  using (employee_id = public.current_employee_id() and status = 'pending')
  with check (employee_id = public.current_employee_id() and status = 'pending'
              and reviewed_by is null and reviewed_at is null and paid_at is null
              and approved_amount is null and payroll_run_id is null and pay_month is null);
create policy "delete own pending expense claim" on public.expense_claims for delete to authenticated
  using (employee_id = public.current_employee_id() and status = 'pending');
create policy "payroll admin manages expense claims" on public.expense_claims for all to authenticated
  using (public.is_payroll_admin()) with check (public.is_payroll_admin());

-- ---------------------------------------------------------------------
-- Performance (KRA)
-- ---------------------------------------------------------------------
create policy "read own/team kra reviews" on public.kra_reviews for select to authenticated
  using (public.can_see_employee(employee_id));
create policy "hr manages kra reviews" on public.kra_reviews for all to authenticated
  using (public.is_hr_admin()) with check (public.is_hr_admin());

create policy "read own/team kra items" on public.kra_items for select to authenticated
  using (public.can_see_kra(review_id));
create policy "hr manages kra items" on public.kra_items for all to authenticated
  using (public.is_hr_admin()) with check (public.is_hr_admin());

create policy "read own/team pips" on public.pips for select to authenticated
  using (public.can_see_employee(employee_id));
create policy "hr manages pips" on public.pips for all to authenticated
  using (public.is_hr_admin()) with check (public.is_hr_admin());
create policy "manager updates reportee pip" on public.pips for update to authenticated
  using (public.is_manager_of(employee_id)) with check (public.is_manager_of(employee_id));

-- ---------------------------------------------------------------------
-- Checklists, exit & FnF
-- ---------------------------------------------------------------------
create policy "read own/team checklists" on public.employee_checklist_items for select to authenticated
  using (public.can_see_employee(employee_id) or public.is_payroll_admin());
create policy "hr manages checklists" on public.employee_checklist_items for all to authenticated
  using (public.is_hr_admin()) with check (public.is_hr_admin());

create policy "read own/team exit" on public.employee_exits for select to authenticated
  using (public.can_see_employee(employee_id) or public.is_payroll_admin());
create policy "payroll admin manages exits" on public.employee_exits for all to authenticated
  using (public.is_payroll_admin()) with check (public.is_payroll_admin());

-- ---------------------------------------------------------------------
-- Insurance, letters, policies, compliance, budget
-- ---------------------------------------------------------------------
create policy "read own insurance or as hr" on public.insurance_policies for select to authenticated
  using (employee_id = public.current_employee_id() or public.is_payroll_admin());
create policy "hr manages insurance" on public.insurance_policies for all to authenticated
  using (public.is_hr_admin()) with check (public.is_hr_admin());

create policy "hr manages letter templates" on public.letter_templates for all to authenticated
  using (public.is_hr_admin()) with check (public.is_hr_admin());

create policy "read own letters or as hr" on public.issued_letters for select to authenticated
  using (employee_id = public.current_employee_id() or public.is_hr_admin());
create policy "hr manages issued letters" on public.issued_letters for all to authenticated
  using (public.is_hr_admin()) with check (public.is_hr_admin());

create policy "read approved policies" on public.policy_documents for select to authenticated
  using (status = 'approved' or public.is_hr_admin());
create policy "hr edits draft policies" on public.policy_documents for all to authenticated
  using (public.is_hr_admin())
  with check (public.is_hr_admin() and (status <> 'approved' or public.has_role('super_admin')));

create policy "read own acknowledgements or as hr" on public.policy_acknowledgements for select to authenticated
  using (employee_id = public.current_employee_id() or public.is_hr_admin());

create policy "payroll admin manages compliance" on public.compliance_items for all to authenticated
  using (public.is_payroll_admin()) with check (public.is_payroll_admin());

create policy "payroll admin manages budgets" on public.budgets for all to authenticated
  using (public.is_payroll_admin()) with check (public.is_payroll_admin());

-- ---------------------------------------------------------------------
-- Office operations
-- ---------------------------------------------------------------------
create policy "read live announcements" on public.announcements for select to authenticated
  using ((publish_at <= now() and (expires_at is null or expires_at > now())) or public.is_hr_admin());
create policy "hr manages announcements" on public.announcements for all to authenticated
  using (public.is_hr_admin()) with check (public.is_hr_admin());

create policy "read own assets or as hr" on public.assets for select to authenticated
  using (assigned_to = public.current_employee_id() or public.is_payroll_admin());
create policy "hr manages assets" on public.assets for all to authenticated
  using (public.is_hr_admin()) with check (public.is_hr_admin());

create policy "super admin reads audit log" on public.audit_logs for select to authenticated
  using (public.has_role('super_admin'));

-- ---------------------------------------------------------------------
-- Grants: the anon (logged-out) role gets nothing.
-- ---------------------------------------------------------------------
revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon;

revoke execute on all functions in schema public from public, anon;
grant  execute on all functions in schema public to authenticated, service_role;
-- internal helpers: only callable from other definer functions / service role
revoke execute on function public._allocate_leave_balances(int, uuid) from authenticated;
revoke execute on function public._create_checklist(uuid, public.checklist_kind) from authenticated;
