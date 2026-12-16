-- =====================================================================
-- Boticx Lab Office CRM — 4/4 Storage buckets + policies
--
-- Path convention for per-employee buckets:  <employee_id>/<file name>
--   employee-documents/3f2a.../pan-card.pdf
--   payslips/3f2a.../2026-12.pdf            (written only by the generate-payslips function)
--   receipts/3f2a.../taxi-2026-12-03.jpg
--   avatars/3f2a.../avatar.png              (public bucket)
--   company-assets/logo.png                 (public bucket)
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('avatars',            'avatars',            true,   2097152, array['image/png','image/jpeg','image/webp']),
  ('company-assets',     'company-assets',     true,   5242880, array['image/png','image/jpeg','image/webp','image/svg+xml']),
  ('employee-documents', 'employee-documents', false, 10485760, array['application/pdf','image/png','image/jpeg','image/webp']),
  ('payslips',           'payslips',           false,  5242880, array['application/pdf']),
  ('receipts',           'receipts',           false, 10485760, array['application/pdf','image/png','image/jpeg','image/webp'])
on conflict (id) do nothing;

-- ---------- employee-documents ----------
create policy "crm: read own or hr employee-documents" on storage.objects for select to authenticated
  using (bucket_id = 'employee-documents'
         and ((storage.foldername(name))[1] = public.current_employee_id()::text or public.is_hr_admin()));
create policy "crm: upload own or hr employee-documents" on storage.objects for insert to authenticated
  with check (bucket_id = 'employee-documents'
              and ((storage.foldername(name))[1] = public.current_employee_id()::text or public.is_hr_admin()));
create policy "crm: hr updates employee-documents" on storage.objects for update to authenticated
  using (bucket_id = 'employee-documents' and public.is_hr_admin());
create policy "crm: hr deletes employee-documents" on storage.objects for delete to authenticated
  using (bucket_id = 'employee-documents' and public.is_hr_admin());

-- ---------- payslips (read only; written by the service role) ----------
create policy "crm: read own or payroll payslips" on storage.objects for select to authenticated
  using (bucket_id = 'payslips'
         and ((storage.foldername(name))[1] = public.current_employee_id()::text or public.is_payroll_admin()));

-- ---------- receipts ----------
create policy "crm: read own/team/payroll receipts" on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and (
           (storage.foldername(name))[1] = public.current_employee_id()::text
           or public.is_payroll_admin()
           or exists (select 1 from public.employees e
                       where e.id::text = (storage.foldername(name))[1]
                         and e.reporting_manager_id = public.current_employee_id())));
create policy "crm: upload own receipts" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = public.current_employee_id()::text);
create policy "crm: delete own receipts" on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = public.current_employee_id()::text);

-- ---------- avatars (public read) ----------
create policy "crm: upload own or hr avatars" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars'
              and ((storage.foldername(name))[1] = public.current_employee_id()::text or public.is_hr_admin()));
create policy "crm: update own or hr avatars" on storage.objects for update to authenticated
  using (bucket_id = 'avatars'
         and ((storage.foldername(name))[1] = public.current_employee_id()::text or public.is_hr_admin()));
create policy "crm: read avatars" on storage.objects for select to authenticated
  using (bucket_id = 'avatars');
create policy "crm: delete own or hr avatars" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars'
         and ((storage.foldername(name))[1] = public.current_employee_id()::text or public.is_hr_admin()));

-- ---------- company-assets (public read, HR writes) ----------
create policy "crm: read company-assets" on storage.objects for select to authenticated
  using (bucket_id = 'company-assets');
create policy "crm: hr uploads company-assets" on storage.objects for insert to authenticated
  with check (bucket_id = 'company-assets' and public.is_hr_admin());
create policy "crm: hr updates company-assets" on storage.objects for update to authenticated
  using (bucket_id = 'company-assets' and public.is_hr_admin());
create policy "crm: hr deletes company-assets" on storage.objects for delete to authenticated
  using (bucket_id = 'company-assets' and public.is_hr_admin());
