# BoticX Labs Office CRM: Backend (Supabase)

There is no separate Node server. All backend logic lives in Supabase:

| Piece | Where | What it does |
|---|---|---|
| Schema | `migrations/20261216100000_core_schema.sql` | Every table, enum and generated column |
| Core rules | `migrations/20261216100100_functions.sql` | Regions and working days, leave, comp off, attendance, salary split, reimbursements, payroll |
| Modules | `migrations/20261216100150_modules.sql` | KRA/appraisal, checklists, exit and FnF, letters, policies, compliance, insurance, dashboards |
| Security | `migrations/20261216100200_rls_policies.sql` | Row Level Security on every table, plus grants |
| File storage | `migrations/20261216100300_storage.sql` | Buckets: `employee-documents`, `payslips`, `receipts` (private); `avatars`, `company-assets` (public) |
| Edge Functions | `supabase/functions/` | `invite-employee` (create logins), `generate-payslips` (PDF + SMTP email) |
| Starter data | `supabase/seed.sql` | Company, IN/NP regions, departments, leave types, KRA bands, checklists, compliance items, letter templates, HR policies HR-00…06, holidays |
| Tests | `tests/db.test.mjs` | 98 checks on an in-process Postgres (`npm i && npm run test:db`) |

The React app (on Hostinger) talks to Supabase directly with the **publishable key**. RLS and the permission checks inside each RPC keep the data safe.

---

## 1. Deploy

```bash
brew install supabase/tap/supabase
cd backend
supabase login                                   # opens the browser
supabase link --project-ref hifysazqszselmaztipi # type the DB password yourself when asked
supabase db push                                 # applies the 5 migrations
# then paste supabase/seed.sql into Dashboard → SQL Editor and run it (once)
supabase functions deploy invite-employee
supabase functions deploy generate-payslips
supabase secrets set SITE_URL=https://your-crm-domain.com
# payslip emails (SMTP: port 465 only; 25/587 are blocked on Edge Functions)
supabase secrets set SMTP_HOST=smtp.hostinger.com SMTP_PORT=465 \
  SMTP_USER=hr@yourdomain.com SMTP_PASS='your-mailbox-password' \
  EMAIL_FROM="BoticX Labs HR <hr@yourdomain.com>"
```

**No CLI (easiest):** in **Dashboard → SQL Editor**, paste and run [`supabase/setup/01_database.sql`](supabase/setup/01_database.sql). It holds all migrations and the seed in one transaction and refuses to run twice. Then follow section 3.
After changing a migration or the seed, rebuild it with `npm run build:setup` and check it with `npm run test:setup`.

## 2. Dashboard settings

- **Authentication → Sign In / Providers → Email:** turn **off** "Allow new users to sign up". Only HR creates logins.
- **Authentication → URL Configuration:** set Site URL to the CRM domain. Add `https://your-crm-domain.com/set-password` and `https://your-crm-domain.com/**` to Redirect URLs.
- **Authentication → Emails → SMTP Settings:** host `smtp.hostinger.com`, port `465`, your mailbox and its password, sender "BoticX Labs HR". Then raise **Rate Limits → emails per hour** (e.g. 100). This sends invite and password-reset mail.

## 3. Create the first super admin

1. Dashboard → Authentication → Users → **Add user** (your email + password, tick Auto Confirm).
2. Open [`supabase/setup/02_super_admin.sql`](supabase/setup/02_super_admin.sql), set your email and name at the top, then paste it into the SQL Editor and run it. It is safe to run again.

Everyone else is added from the app (**Employees → Add employee**, then **Invite**).

## 4. Roles

| Role | Can |
|---|---|
| `super_admin` (Director) | Everything, including all roles, final KRA approval, and reopening payroll |
| `hr` | Employees, master data, leave/attendance, KRA, checklists, letters, policies, assets, insurance, payroll; grants manager/accounts roles |
| `accounts` | Salary structures, payroll, reimbursements, FnF, compliance, budgets, bank details |
| `manager` | Approval rights come from `reporting_manager_id`: approves direct reportees' leave, comp off, attendance corrections and claims, and runs their KRAs |
| `employee` | Own profile, leave, attendance, payslips (after approval), claims, KRA self-review, policy acknowledgement |

## 5. Rules built in (from the BoticX HR workbook)

- **Regions:** India (INR, Sunday off, PF/ESIC) and Nepal (NPR, Sat + Sun off, no Indian statutory deductions). Office hours are 10:00–19:00, editable per region. Holidays can apply to one region or to all.
- **Attendance:**
  - Late means more than 15 minutes after start; 3 late marks cost ½ day LOP.
  - Under 4 h worked counts as a half day.
  - WFH is limited to 4 days a month.
  - Corrections must be requested within 2 working days.
- **Leave:**
  - CL 12 a year: max 3 days in a row, 1 day notice, can't be combined with EL.
  - SL 6 a year: certificate needed for more than 2 days.
  - EL 15 a year: accrues 1.25 a month, only after confirmation, carry forward max 30, 7 days notice for 3+ days, encashed at exit.
  - Maternity 182 calendar days; Paternity 5 days.
  - Comp off: valid 30 days.
  - LOP: unpaid.
- **Probation and notice:** probation is 6 months. Notice is 15 days on probation and 30 days once confirmed.
- **Salary and payroll:**
  - Salary split: Basic 50% of gross, HRA 40% of Basic, Special = the rest.
  - Deductions: PF 12/12 on wages up to ₹15k; ESIC 0.75/3.25 when gross ≤ ₹21k; PT 0 (UP).
  - Payroll flow: draft → approve (payslips become visible) → PDFs/email → paid. Approved claims are added to the next payroll.
- **Reimbursement limits:** two-wheeler ₹4/km, four-wheeler ₹9/km, DA ₹1,000/day, hotel ₹3,000/night, mobile ₹1,000. Claims are due within 30 days.
- **KRA:**
  - Each review has 4–6 KRAs. Weights are 10–40% each and must total 100. Achievement is capped at 120%.
  - Bands: Outstanding / Exceeds / Meets / Below / Needs Improvement. Needs Improvement auto-creates a 60-day PIP.
  - Workflow: draft → active → self review → manager → HR → Director → closed.
- **Exit and FnF:** net = salary + EL encashment + other payables − notice shortfall recovery − other recoveries. Approval requires the exit checklist to be complete.

All of these numbers live in `company_settings`, `regions` and `leave_types`, and can be edited in the app under **Settings**.

## 6. RPCs used by the app

```text
dashboard_summary · hr_dashboard(_from,_to,_payroll_month) · my_roles
check_in(_is_wfh) · check_out · request_regularization · review_regularization
apply_leave · review_leave · cancel_leave · attach_leave_document · request_comp_off · review_comp_off
allocate_leave_balances(_year) · confirm_employee · update_my_profile
salary_breakup(_structure_id) · generate_payroll · approve_payroll · mark_payroll_paid · reopen_payroll
review_expense(_claim_id,_approve,_note,_approved_amount) · mark_expense_paid
kra_create_review · kra_save_items · kra_agree · kra_self_assess · kra_manager_review · kra_hr_review · kra_approve · kra_close · kra_send_back
update_checklist_item · initiate_exit · calculate_fnf · approve_fnf · mark_fnf_paid
render_letter · issue_letter · approve_policy · acknowledge_policy · mark_compliance_done
```

Views: `kra_review_scores`, `kra_annual_scores`, `checklist_progress`, `compliance_calendar`, `insurance_register`.
Edge Functions: `invite-employee { employee_ids, redirect_to?, temporary_password? }` and `generate-payslips { payroll_run_id, employee_ids?, send_email? }`.

## 7. Still to do with real data

- [ ] Fill the Employee Master / Salary Structure sheets → import script
- [ ] Company LLPIN / GSTIN / PAN / TAN / signatory → Settings → HR rules
- [ ] Remaining 2027 festival dates for India → Settings → Holidays
- [ ] The HR policy text still says 9:30–6:30 (copied verbatim from the workbook). The app uses 10:00–19:00 per region. Edit the policy in **Policies** if needed.
