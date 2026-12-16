-- =====================================================================
-- BoticX Labs Office CRM — starter data
-- Source: "BoticX_Launch_Requirements_Tracker" (HR Settings, policies, letters,
-- compliance calendar) and "Attendance_Tracker_Dec2026_Jun2027" (regions, holidays).
-- Safe to re-run (inserts skip existing rows).
-- =====================================================================

-- ---------- Company ----------
update public.company_settings
   set company_name = 'BoticX Labs',
       legal_name   = 'BoticX Labs LLP',
       address      = coalesce(address, 'Ghaziabad, Uttar Pradesh, India')
 where id = 1;

-- ---------- Regions (Attendance Tracker "Setup": India Mon–Sat, Nepal Mon–Fri) ----------
insert into public.regions (code, name, timezone, currency, weekly_offs, office_start_time, office_end_time, indian_statutory, is_default) values
  ('IN', 'India', 'Asia/Kolkata',   'INR', '{0}',   '10:00', '19:00', true,  true),
  ('NP', 'Nepal', 'Asia/Kathmandu', 'NPR', '{0,6}', '10:00', '19:00', false, false)
on conflict (code) do nothing;

-- ---------- Departments (HR Settings) ----------
insert into public.departments (name) values
  ('Management'), ('Sales'), ('Marketing'), ('Technology'), ('Operations'), ('HR & Admin'), ('Finance')
on conflict (name) do nothing;

-- ---------- Leave types (Leave Policy HR-02) ----------
insert into public.leave_types
  (code, name, description, annual_quota, accrual_per_month, is_paid, carry_forward, max_carry_forward,
   encashable_at_exit, allow_half_day, max_consecutive_days, min_notice_days, notice_applies_from_days,
   certificate_after_days, allowed_in_probation, counts_calendar_days, eligible_gender,
   eligible_employment_types, is_comp_off, sort_order) values
  ('CL',  'Casual Leave', 'Personal or urgent work. Max 3 consecutive days. Not carried forward or encashed; cannot be combined with EL.',
          12,   null, true,  false, null, false, true,  3,    1, 0,  null, true,  false, null, null, false, 1),
  ('SL',  'Sick Leave', 'Illness. Inform the same day before 10:00 AM. Medical certificate for more than 2 consecutive days.',
          6,    null, true,  false, null, false, true,  null, 0, 0,  2,    true,  false, null, null, false, 2),
  ('EL',  'Earned Leave', 'Accrues 1.25 days/month; usable after confirmation; up to 30 days carried forward; encashed at exit (Basic / 26 x days). Apply 7 days ahead for 3+ days.',
          15,   1.25, true,  true,  30,   true,  false, null, 7, 3,  null, false, false, null, '{full_time,part_time}', false, 3),
  ('ML',  'Maternity Leave', '182 days (26 weeks) as per the Maternity Benefit Act, 1961. Inform 8 weeks in advance.',
          null, null, true,  false, null, false, false, 182,  0, 0,  null, true,  true,  'female', null, false, 4),
  ('PL',  'Paternity Leave', '5 working days within 3 months of the child''s birth. Inform 2 weeks in advance.',
          null, null, true,  false, null, false, false, 5,    0, 0,  null, true,  false, 'male', null, false, 5),
  ('CO',  'Comp Off', 'Earned for pre-approved work on a weekly off / holiday. Use within 30 days.',
          null, null, true,  false, null, false, false, null, 0, 0,  null, true,  false, null, null, true, 6),
  ('LOP', 'Loss of Pay', 'Unpaid leave when no balance is available. Deducted at Monthly Gross / days in month.',
          null, null, false, false, null, false, true,  null, 0, 0,  null, true,  false, null, null, false, 7)
on conflict (code) do nothing;

-- ---------- KRA rating bands (KRA Policy HR-03 §6, §8) ----------
insert into public.kra_rating_bands (min_score, rating, increment_min_pct, increment_max_pct, triggers_pip, sort_order) values
  (0,   'Needs Improvement',    0,  0,  true,  1),
  (60,  'Below Expectations',   0,  5,  false, 2),
  (80,  'Meets Expectations',   6,  10, false, 3),
  (100, 'Exceeds Expectations', 10, 15, false, 4),
  (110, 'Outstanding',          15, 20, false, 5)
on conflict (min_score) do nothing;

-- ---------- Joining checklist (Joining Checklist sheet) ----------
insert into public.checklist_templates (kind, item_key, label, responsible, sort_order) values
  ('joining', 'offer_letter',        'Offer Letter Accepted',              'HR',           1),
  ('joining', 'appointment_letter',  'Appointment Letter Signed',          'HR',           2),
  ('joining', 'nda',                 'NDA / IP Agreement Signed',          'HR',           3),
  ('joining', 'kyc_docs',            'KYC Docs (PAN / Aadhaar)',           'HR',           4),
  ('joining', 'education_docs',      'Education & Experience Docs',        'HR',           5),
  ('joining', 'bank_details',        'Bank Details & Cancelled Cheque',    'HR',           6),
  ('joining', 'photos_emergency',    'Photos & Emergency Contact',         'HR',           7),
  ('joining', 'background_check',    'Background Verification',            'HR',           8),
  ('joining', 'employee_id',         'Employee ID Created',                'HR',           9),
  ('joining', 'official_email',      'Official Email Created',             'IT',          10),
  ('joining', 'laptop_issued',       'Laptop / Equipment Issued',          'IT / Admin',  11),
  ('joining', 'tool_access',         'Tool Access Given',                  'IT',          12),
  ('joining', 'pf_esic',             'PF / ESIC Enrolment',                'Accounts',    13),
  ('joining', 'insurance',           'Insurance Enrolment',                'HR',          14),
  ('joining', 'policy_ack',          'Policy Handbook Acknowledged',       'Employee',    15),
  ('joining', 'induction',           'Induction Completed',                'HR / Manager',16),
  ('joining', 'kras_set',            'KRAs Set (within 15 days)',          'Manager',     17)
on conflict (kind, item_key) do nothing;

-- ---------- Exit checklist (Exit & FnF sheet) ----------
insert into public.checklist_templates (kind, item_key, label, responsible, sort_order) values
  ('exit', 'resignation_accepted', 'Resignation Accepted',                 'HR',          1),
  ('exit', 'handover',             'Handover Done',                        'Manager',     2),
  ('exit', 'equipment_returned',   'Laptop / Equipment Returned',          'IT / Admin',  3),
  ('exit', 'id_cards_returned',    'ID & Access Cards Returned',           'IT / Admin',  4),
  ('exit', 'access_revoked',       'Email / Tool Access Revoked',          'IT / Admin',  5),
  ('exit', 'confidentiality',      'Confidentiality Declaration Signed',   'HR',          6),
  ('exit', 'exit_interview',       'Exit Interview Done',                  'HR',          7),
  ('exit', 'dues_cleared',         'Accounts Dues Cleared',                'Accounts',    8),
  ('exit', 'relieving_letter',     'Relieving / Experience Letter Issued', 'HR',          9),
  ('exit', 'pf_transfer',          'PF Exit / Transfer Guided',            'HR',         10)
on conflict (kind, item_key) do nothing;

-- ---------- Compliance calendar (Compliance Calendar sheet) ----------
insert into public.compliance_items (name, authority, frequency, due_day, due_month, responsible, remarks, sort_order)
select * from (values
  ('Salary Payment', 'Code on Wages / Appointment Letter', 'monthly'::public.compliance_freq, 7::smallint, null::smallint, 'Accounts', 'Pay by 7th of next month', 1),
  ('TDS on Salary – Deposit', 'Income Tax (Sec 192)', 'monthly', 7, null, 'Accounts', 'March TDS due by 30 April', 2),
  ('PF – ECR Filing & Payment', 'EPFO', 'monthly', 15, null, 'Accounts / HR', 'Employee 12% + Employer 12%', 3),
  ('ESIC – Contribution Payment', 'ESIC', 'monthly', 15, null, 'Accounts / HR', 'If gross ≤ ESIC limit', 4),
  ('TDS Return Form 24Q – Q1 (Apr–Jun)', 'Income Tax', 'annual', 31, 7, 'Accounts', null, 5),
  ('TDS Return Form 24Q – Q2 (Jul–Sep)', 'Income Tax', 'annual', 31, 10, 'Accounts', null, 6),
  ('TDS Return Form 24Q – Q3 (Oct–Dec)', 'Income Tax', 'annual', 31, 1, 'Accounts', null, 7),
  ('TDS Return Form 24Q – Q4 (Jan–Mar)', 'Income Tax', 'annual', 31, 5, 'Accounts', null, 8),
  ('Form 16 to Employees', 'Income Tax', 'annual', 15, 6, 'Accounts / HR', null, 9),
  ('POSH Annual Report to District Officer', 'POSH Act, 2013', 'annual', 31, 1, 'IC / HR', 'For previous calendar year', 10),
  ('Holiday List for Next Year', 'Company policy', 'annual', 15, 12, 'HR', 'Publish next year''s holiday list', 11),
  ('Annual Appraisal & Increments', 'KRA Policy', 'annual', 31, 1, 'HR / Director', 'Based on 4 quarterly scores', 12),
  ('Policy Handbook Review', 'Company policy', 'annual', 31, 3, 'HR / Director', 'Review all HR policies yearly', 13),
  ('Bonus Payment (if applicable)', 'Payment of Bonus Act / Code on Wages', 'annual', 30, 11, 'Accounts', 'Applies if 20+ employees; within 8 months of FY end', 14),
  ('Professional Tax', 'State law', 'as_applicable', null, null, 'Accounts', 'Not levied in Uttar Pradesh – update if office moves', 15),
  ('Shops & Establishment Registration', 'UP Shops & Commercial Establishments Act', 'as_applicable', null, null, 'Admin', 'Check registration / renewal status', 16),
  ('Insurance Renewal (GMC / GPA)', 'Insurer', 'as_applicable', null, null, 'HR', 'See Insurance register – Renew Soon alert', 17)
) v(name, authority, frequency, due_day, due_month, responsible, remarks, sort_order)
where not exists (select 1 from public.compliance_items);

-- ---------- Letter templates (Letter Templates sheet) ----------
insert into public.letter_templates (code, title, subject, body, sort_order) values
('offer', 'Offer Letter', 'Offer of Employment – {{designation}}', $l$Date: {{letter_date}}

To,
{{employee_name}}

Subject: Offer of Employment – {{designation}}

Dear {{employee_name}},

We are pleased to offer you the position of {{designation}} in the {{department}} team at {{company_name}}. Your expected date of joining is {{date_of_joining}} and your place of work will be {{work_location}}.

Your total annual compensation (CTC) will be {{annual_ctc}}. The detailed salary breakup will be shared with your Appointment Letter.

You will be on probation for {{probation_months}} months from your date of joining. This offer is subject to satisfactory verification of your documents and references, and to your signing the company's NDA & IP Assignment Agreement on joining.

Please confirm your acceptance by signing and returning a copy of this letter within 3 days. We look forward to welcoming you to {{company_name}}.

For {{company_name}}

{{signatory_name}}
{{signatory_designation}}

Accepted by (Employee Signature): ______________________     Date: ____________$l$, 1),

('appointment', 'Appointment Letter', 'Letter of Appointment', $l$Date: {{letter_date}}

To,
{{employee_name}}

Subject: Letter of Appointment

Dear {{employee_name}},

Further to your acceptance of our offer, we are pleased to appoint you as {{designation}} in the {{department}} department with effect from {{date_of_joining}}, on the following terms and conditions:

1. Compensation: Annual CTC of {{annual_ctc}}, as per the salary structure annexed. Salary is paid by bank transfer by the {{salary_pay_day}}th of the following month, after statutory deductions (PF, ESIC, Professional Tax, TDS) as applicable.

2. Probation: {{probation_months}} months from the date of joining, which may be extended by up to 3 months. On successful completion you will receive a Confirmation Letter.

3. Working Hours: {{office_hours}}, as per the working days of your location. Weekly offs and holidays are as per the published holiday list.

4. Leave & Holidays: As per the company's Leave & Attendance Policy (HR-02).

5. Notice Period: {{notice_days_probation}} days during probation and {{notice_days_confirmed}} days after confirmation, from either side, or salary in lieu of notice.

6. Confidentiality & IP: You must sign and comply with the NDA & IP Assignment Agreement. All work, code, content and data created during your employment belong to the company.

7. Reporting: You will report to {{reporting_manager}} or any other person nominated by the management.

8. Company Policies: You will follow all company policies (HR, Joining, Leave, KRA, Exit & FnF, Insurance, POSH), as amended from time to time.

9. Termination: The company may terminate employment without notice for misconduct, breach of confidentiality, or for providing false information or documents.

For {{company_name}}

{{signatory_name}}
{{signatory_designation}}

Accepted by (Employee Signature): ______________________     Date: ____________$l$, 2),

('nda', 'Non-Disclosure & IP Assignment Agreement', 'Non-Disclosure & IP Assignment Agreement', $l$This Non-Disclosure & IP Assignment Agreement is made on {{letter_date}} between {{legal_name}}, {{company_address}} (the "Company") and {{employee_name}}, {{designation}} (the "Employee").

1. Confidential Information includes source code, product designs, AI models, business plans, client / school lists, pricing, leads, financial data, employee data and any information marked or understood to be confidential.

2. Obligations: The Employee will use Confidential Information only for company work, will not disclose it to anyone outside the company, and will not copy it to personal devices, personal email or unapproved cloud storage.

3. Intellectual Property: All inventions, code, content, designs and work products created during employment, or using company resources, are the sole property of the Company. The Employee assigns all rights in them to the Company and will sign any documents needed to register them.

4. Return of Material: On exit, or whenever requested, the Employee will return or permanently delete all Confidential Information and company property.

5. Non-Solicitation: For 12 months after leaving, the Employee will not solicit the Company's clients, schools or employees.

6. Duration: These obligations apply during employment and for 3 years after exit; obligations on trade secrets and IP continue indefinitely.

7. Remedies & Jurisdiction: Breach may lead to termination and legal action, including injunctive relief. This agreement is governed by the laws of India; courts at Ghaziabad, Uttar Pradesh shall have jurisdiction.

For {{company_name}}:  ______________________          Employee ({{employee_name}}):  ______________________$l$, 3),

('confirmation', 'Confirmation Letter', 'Confirmation of Employment', $l$Date: {{letter_date}}

To,
{{employee_name}}

Subject: Confirmation of Employment

Dear {{employee_name}},

We are pleased to inform you that, on successful completion of your probation period, your employment as {{designation}} is confirmed with effect from {{confirmation_date}}.

All other terms of your Appointment Letter remain unchanged. Your notice period after confirmation is {{notice_days_confirmed}} days.

We appreciate your contribution and wish you continued success with us.

For {{company_name}}

{{signatory_name}}
{{signatory_designation}}$l$, 4),

('relieving', 'Relieving & Experience Letter', 'Relieving & Experience Letter', $l$Date: {{letter_date}}

TO WHOM IT MAY CONCERN

This is to certify that {{employee_name}} was employed with {{company_name}} as {{designation}} in the {{department}} department from {{date_of_joining}} to {{last_working_day}}.

{{employee_name}} has been relieved from duties at the close of working hours on {{last_working_day}}, after completing all exit formalities and the full-and-final settlement.

During the tenure, the employee's conduct was found to be good. We wish them all the best in their future endeavours.

For {{company_name}}

{{signatory_name}}
{{signatory_designation}}$l$, 5)
on conflict (code) do nothing;

-- ---------- Policies (all 7 policy sheets, imported verbatim) & holidays (Attendance Tracker) ----------
insert into public.policy_documents (code, title, summary, content, sort_order) values
  ($q$HR-00$q$, $q$HR Policies — Summary$q$, $q$Summary of all policy clauses (working hours, leave, WFH, travel, reimbursement, assets, confidentiality, data security, employment terms, insurance, conduct).$q$, $q$## Working Hours

**1.1 Office Hours** — Standard working hours are 9:30 AM to 6:30 PM, Monday to Saturday, with a 1-hour lunch break (8 net working hours per day).  
*Applies to: All Employees · Owner: HR*

**1.2 Weekly Off & Holidays** — Sunday is the weekly off. The company publishes the list of public holidays at the start of each calendar year.  
*Applies to: All Employees · Owner: HR*

**1.3 Attendance Marking** — Employees must mark attendance daily (biometric / app / register). Arriving more than 15 minutes late 3 times in a month counts as a half-day leave.  
*Applies to: All Employees · Owner: HR*

**1.4 Weekend / Holiday Work** — Work on a weekly off or holiday must be pre-approved by the manager and earns one Comp Off, to be used within 30 days.  
*Applies to: All Employees · Owner: HR*


## Leave

**2.1 Annual Entitlement** — Annual leave entitlement: Casual Leave 12 days, Sick Leave 6 days, Earned Leave 15 days. Leave year runs January to December.  
*Applies to: Confirmed Employees · Owner: HR*

**2.2 Applying for Leave** — Apply to the reporting manager / HR at least 1 day in advance for casual leave and 7 days in advance for earned leave of 3 or more days. Sick leave must be informed the same day before 10:00 AM.  
*Applies to: All Employees · Owner: HR*

**2.3 Sick Leave** — A medical certificate is required for sick leave of more than 2 consecutive days.  
*Applies to: All Employees · Owner: HR*

**2.4 Carry Forward & Encashment** — Only Earned Leave can be carried forward (maximum 30 days). Unused Earned Leave is encashed on Basic salary at full-and-final settlement.  
*Applies to: Confirmed Employees · Owner: HR*

**2.5 Unapproved Absence** — Absence without approval or beyond leave balance is treated as Loss of Pay. Absence of 3 or more consecutive days without information may be treated as absconding.  
*Applies to: All Employees · Owner: HR*

**2.6 Leave During Probation** — Employees on probation (6 months) may avail Casual and Sick Leave only. Earned Leave accrues but can be used after confirmation.  
*Applies to: Probationers · Owner: HR*

**2.7 Maternity & Paternity** — Maternity leave of 182 days as per the Maternity Benefit Act, 1961. Paternity leave of 5 days within 3 months of child birth.  
*Applies to: All Employees · Owner: HR*


## Work From Home

**3.1 Eligibility** — WFH is allowed up to 4 days per month for eligible roles, with prior manager approval at least 1 day in advance.  
*Applies to: Eligible Roles · Owner: HR / Manager*

**3.2 Availability** — During WFH, employees must be online and reachable during office hours, attend scheduled calls and share a daily work update.  
*Applies to: Eligible Roles · Owner: Manager*

**3.3 Secure Working** — Use only company-approved devices and secure, password-protected internet. Do not access company systems on public Wi-Fi without VPN.  
*Applies to: Eligible Roles · Owner: IT / Admin*


## Travel

**4.1 Travel Approval** — All business travel must be pre-approved by the reporting manager. Outstation travel requires a travel request at least 3 days in advance.  
*Applies to: All Employees · Owner: Admin*

**4.2 Local Travel** — Local business travel by own vehicle is reimbursed at ₹4/km (two-wheeler) and ₹9/km (four-wheeler), supported by a travel log.  
*Applies to: Field & Sales Staff · Owner: Admin / Accounts*

**4.3 Outstation Travel** — Outstation daily allowance is ₹1,000 per day; hotel stay up to ₹3,000 per night. Train (3AC/2AC) or economy air as approved.  
*Applies to: All Employees · Owner: Admin / Accounts*


## Reimbursement

**5.1 Claim Process** — Submit claims with original bills / receipts within 30 days of the expense. Approved claims are paid with the next monthly payroll.  
*Applies to: All Employees · Owner: Accounts*

**5.2 Eligible Expenses** — Business travel, client / school meetings, approved tools and subscriptions, and mobile / internet up to ₹1,000 per month for eligible roles.  
*Applies to: All Employees · Owner: Accounts*

**5.3 Non-reimbursable Expenses** — Personal expenses, fines / penalties, alcohol and expenses without valid bills are not reimbursed.  
*Applies to: All Employees · Owner: Accounts*


## Equipment & Assets

**6.1 Issue of Assets** — Laptops, phones, ID cards and other assets are issued against a signed asset acknowledgement and recorded in the employee file.  
*Applies to: All Employees · Owner: IT / Admin*

**6.2 Care & Use** — Company assets are for official use only. Loss or damage due to negligence may be recovered from the employee.  
*Applies to: All Employees · Owner: IT / Admin*

**6.3 Return of Assets** — All company assets must be returned on or before the last working day; unreturned assets are recovered in the full-and-final settlement.  
*Applies to: All Employees · Owner: IT / Admin*


## Confidentiality & IP

**7.1 NDA / IP Agreement** — Every employee must sign the NDA & IP Assignment Agreement before joining. All work product, code, designs and content created during employment belong to the company.  
*Applies to: All Employees · Owner: HR*

**7.2 Confidential Information** — Customer data, school / lead lists, pricing, product roadmaps, source code and financials must not be shared outside the company without written authorisation.  
*Applies to: All Employees · Owner: Management*

**7.3 Post-Exit Obligations** — Confidentiality obligations continue after exit. Company data must not be copied to personal devices or personal accounts.  
*Applies to: All Employees · Owner: HR*


## Data Security

**8.1 Passwords & Access** — Use strong passwords and 2-factor authentication on all company accounts. Never share credentials. Access is granted on a need-to-know basis.  
*Applies to: All Employees · Owner: IT / Admin*

**8.2 Devices & Software** — Install only approved software. Lock devices when unattended and keep them updated with security patches and antivirus.  
*Applies to: All Employees · Owner: IT / Admin*

**8.3 Data Handling** — Store company files only on the company Drive / cloud. Personal data of employees and customers must be handled as per the Digital Personal Data Protection (DPDP) Act, 2023.  
*Applies to: All Employees · Owner: IT / Admin*

**8.4 Incident Reporting** — Report any lost device, phishing email or suspected data leak to IT / Admin immediately, and in any case within 24 hours.  
*Applies to: All Employees · Owner: IT / Admin*

**8.5 Access Revocation** — All system and tool access of an exiting employee is revoked on the last working day.  
*Applies to: All Employees · Owner: IT / Admin*


## Employment Terms

**9.1 Probation & Confirmation** — Probation period is 6 months. Confirmation is issued in writing based on performance review.  
*Applies to: All Employees · Owner: HR*

**9.2 Notice Period** — Notice period is 30 days after confirmation and 15 days during probation. Any shortfall may be recovered in the full-and-final settlement.  
*Applies to: All Employees · Owner: HR*

**9.3 Performance Review** — KRAs are set at the start of each quarter and reviewed quarterly. The annual appraisal is based on the average KRA score and rating.  
*Applies to: All Employees · Owner: HR / Manager*

**9.4 Salary & Payroll** — Salary is credited by the 7th of the following month to the registered bank account. Payslips are shared monthly. Full-and-final settlement is processed within 30 days of the last working day.  
*Applies to: All Employees · Owner: HR / Accounts*


## Insurance & Benefits

**10.1 Group Health Insurance** — Eligible employees are covered under the company Group Health (GMC) policy from the date of joining, as per policy terms.  
*Applies to: Eligible Employees · Owner: HR*

**10.2 Personal Accident Cover** — Employees are covered under Group Personal Accident (GPA) insurance. Nominee details must be kept updated in HR records.  
*Applies to: All Employees · Owner: HR*

**10.3 Statutory Benefits** — PF and ESIC are deducted and deposited as per the statutory rates and limits maintained in HR Settings.  
*Applies to: All Employees · Owner: HR / Accounts*


## Code of Conduct

**11.1 Professional Conduct** — Employees must behave respectfully, maintain professional dress on client / school visits and avoid conflicts of interest.  
*Applies to: All Employees · Owner: HR*

**11.2 Prevention of Sexual Harassment (POSH)** — The company has zero tolerance for sexual harassment. Complaints may be raised with the Internal Committee as per the POSH Act, 2013.  
*Applies to: All Employees · Owner: HR / IC*$q$, 0),
  ($q$HR-01$q$, $q$Joining & Onboarding Policy$q$, $q$Step-by-step joining process for BoticX Labs. Track each employee's progress in the Joining Checklist sheet.$q$, $q$## 1. Purpose & Scope

**1.1 Purpose** — To make sure every new employee joins BoticX Labs through one uniform, documented process — so that offer, appointment, NDA/IP, KYC, bank, payroll, assets and system access are complete from Day 1.  
*Responsible: HR*

**1.2 Scope** — Applies to all full-time, probationary and part-time employees, interns and consultants joining any team (Sales, Marketing, Technology, Operations, HR & Admin, Finance).  
*Responsible: HR*


## 2. Pre-Joining (Offer Stage)

**2.1 Manpower Approval** — Hiring Manager raises the requirement (role, team, budget). Director approves before the position is opened.  
*Responsible: Hiring Manager / Director · Timeline: Before hiring*

**2.2 Selection & Reference Check** — Interview rounds completed and at least one professional reference checked before an offer is made.  
*Responsible: HR / Hiring Manager · Timeline: Before offer*

**2.3 Offer Letter** — HR issues the Offer Letter stating designation, CTC, joining date, work location and probation period. The candidate must accept by signed copy or email.  
*Responsible: HR · Timeline: Accept within 3 days*

**2.4 Pre-Joining Documents** — HR shares the list of mandatory documents (Section 4) and collects soft copies before joining.  
*Responsible: HR · Timeline: 7 days before joining*

**2.5 Background Verification** — Previous employment, education and address are verified. Joining is confirmed subject to satisfactory verification.  
*Responsible: HR · Timeline: Within 30 days of joining*

**2.6 IT & Admin Readiness** — Laptop, official email ID, tool access (Drive, CRM, communication tools), ID card and seat are kept ready.  
*Responsible: IT / Admin · Timeline: 2 days before joining*


## 3. Day-1 Joining Process (Joining Checklist)

**3.1 Document Verification** — Original documents are verified against copies; KYC (PAN, Aadhaar) is marked verified in Employee Master.  
*Responsible: HR · Timeline: Day 1*

**3.2 Appointment Letter** — Appointment Letter issued and signed — covers role, salary, probation, notice period, working hours, leave, confidentiality and code of conduct.  
*Responsible: HR · Timeline: Day 1*

**3.3 NDA & IP Assignment Agreement** — Mandatory. No system or data access is given until the NDA & IP Agreement is signed. All work created during employment belongs to the company.  
*Responsible: HR · Timeline: Day 1*

**3.4 Employee ID & Record** — Employee ID allotted in the format BTX-001, BTX-002 … and full details entered in the Employee Master sheet.  
*Responsible: HR · Timeline: Day 1*

**3.5 Bank, PF & ESIC** — Salary bank account, cancelled cheque, UAN (PF) and ESIC (if applicable) recorded; enrolment completed.  
*Responsible: HR / Accounts · Timeline: Within 7 days*

**3.6 Asset Handover** — Laptop, accessories, SIM / phone and ID card issued against a signed Asset Acknowledgement Form.  
*Responsible: IT / Admin · Timeline: Day 1*

**3.7 Policy Acknowledgement** — Employee reads the HR Policy Handbook (HR Policies, Leave, KRA and Exit policies) and signs the acknowledgement.  
*Responsible: Employee · Timeline: Day 1*

**3.8 Induction & Orientation** — Company introduction, products (BoticX, Skolar Bot), team introductions, tools training and office rules.  
*Responsible: HR / Manager · Timeline: Day 1 – Day 3*

**3.9 Buddy & Reporting Manager** — A buddy is assigned for the first 30 days; reporting manager explains role expectations.  
*Responsible: Manager · Timeline: Day 1*


## 4. Mandatory Joining Documents

**4.1 Identity & Address** — PAN card; Aadhaar card (masked copy — only last 4 digits are stored in records); current and permanent address proof; 2 passport-size photographs.  
*Responsible: Employee · Timeline: Before Day 1*

**4.2 Education** — 10th, 12th, Graduation and Post-Graduation (if any) mark sheets and certificates.  
*Responsible: Employee · Timeline: Before Day 1*

**4.3 Previous Employment** — Relieving letter and experience letter from the last employer, last 3 months' payslips, previous UAN (if any).  
*Responsible: Employee · Timeline: Before Day 1*

**4.4 Bank & Emergency** — Cancelled cheque or bank passbook copy; emergency contact name, relation and phone number; nominee details for insurance and PF.  
*Responsible: Employee · Timeline: Before Day 1*

**4.5 Signed Letters** — Signed Offer Letter, Appointment Letter, NDA & IP Agreement, Asset Acknowledgement and Policy Acknowledgement.  
*Responsible: Employee / HR · Timeline: Day 1*


## 5. First 90 Days & Probation

**5.1 KRA Setting** — Manager sets 4–6 KRAs with weightage and targets as per the KRA Policy, entered in the KRA Performance sheet.  
*Responsible: Manager · Timeline: Within 15 days*

**5.2 Insurance Enrolment** — Employee added to Group Health (GMC) and Group Personal Accident (GPA) policy and recorded in the Insurance sheet.  
*Responsible: HR · Timeline: Within 30 days*

**5.3 30 / 60 Day Check-ins** — Manager holds check-in meetings to review progress and give feedback; HR records any concerns.  
*Responsible: Manager / HR · Timeline: Day 30 and Day 60*

**5.4 Probation & Confirmation** — Probation period is 6 months. The manager submits a confirmation review 15 days before probation ends. Outcome: Confirm, Extend (maximum 3 months) or Separate. A KRA score of 80% or above is expected for confirmation. HR issues the Confirmation Letter.  
*Responsible: Manager / HR · Timeline: End of probation*


## 6. Rules

**6.1 Incomplete Documents** — If any mandatory document is pending beyond 7 days of joining, salary may be held until it is submitted.  
*Responsible: HR*

**6.2 False Information** — Any false information or document found during verification can lead to immediate termination.  
*Responsible: HR*

**6.3 Records & Privacy** — Joining status is tracked in the Joining Checklist sheet. Personal documents are stored securely with restricted access, as per the DPDP Act, 2023.  
*Responsible: HR*


## 7. Responsibilities

**7.1 HR** — Offer, appointment and NDA letters; document collection and verification; Employee ID and records; induction.  
*Responsible: HR*

**7.2 Hiring Manager** — Role briefing, buddy, KRAs, check-ins and probation review.  
*Responsible: Manager*

**7.3 IT / Admin** — Laptop, email, tool access, ID card and seat.  
*Responsible: IT / Admin*

**7.4 Accounts** — Salary set-up and PF / ESIC enrolment.  
*Responsible: Accounts*

**7.5 Employee** — Submit documents on time, sign agreements and follow company policies.  
*Responsible: Employee*$q$, 1),
  ($q$HR-02$q$, $q$Leave & Attendance Policy$q$, $q$Leave types, entitlement, application process and attendance rules. Day counts link to HR Settings. Leave records are kept in the Leave & Attendance sheet.$q$, $q$## 1. Purpose, Scope & Leave Year

**1.1 Purpose** — To give employees fair and transparent leave while making sure work continues smoothly.  
*Responsible: HR*

**1.2 Scope** — All employees. Interns and consultants get Casual and Sick Leave on a pro-rata basis unless their contract says otherwise.  
*Responsible: HR*

**1.3 Leave Year & Pro-rata Credit** — The leave year runs from 1 January to 31 December. Employees joining mid-year get leave credited pro-rata for the remaining months.  
*Responsible: HR*


## 2. Types of Leave & Entitlement

**2.1 Casual Leave (CL)** — 12 days per year. For personal or urgent work. Maximum 3 consecutive days. Cannot be carried forward or encashed, and cannot be combined with Earned Leave.  
*Responsible: Employee / Manager · Timeline: Apply 1 day in advance*

**2.2 Sick Leave (SL)** — 6 days per year. For illness. A medical certificate is required for more than 2 consecutive days. Cannot be carried forward or encashed.  
*Responsible: Employee / Manager · Timeline: Inform same day by 10:00 AM*

**2.3 Earned Leave (EL)** — 15 days per year, accrued at 1.25 days per month. Can be used after confirmation. Up to 30 days can be carried forward to the next year. Unused EL is encashed only at exit (Basic ÷ 26 × days).  
*Responsible: Employee / Manager · Timeline: Apply 7 days in advance (3+ days)*

**2.4 Maternity Leave** — 182 days (26 weeks) for women employees who have worked at least 80 days in the preceding 12 months, as per the Maternity Benefit Act, 1961.  
*Responsible: HR · Timeline: Inform 8 weeks in advance*

**2.5 Paternity Leave** — 5 working days, to be taken within 3 months of the child's birth.  
*Responsible: Manager / HR · Timeline: Inform 2 weeks in advance*

**2.6 Comp Off** — Given for pre-approved work on a weekly off or company holiday (1 day for a full day worked). Must be used within 30 days, otherwise it lapses.  
*Responsible: Manager · Timeline: Use within 30 days*

**2.7 Loss of Pay (LOP)** — Applied when there is no leave balance or the absence is unapproved. Salary is deducted per day = Monthly Gross ÷ days in the month.  
*Responsible: HR / Accounts*


## 3. Holidays & Weekly Off

**3.1 Weekly Off** — Sunday is the weekly off for all employees.  
*Responsible: HR*

**3.2 Company Holidays** — HR publishes the holiday list in December for the next year — including Republic Day (26 Jan), Independence Day (15 Aug), Gandhi Jayanti (2 Oct) and major festivals.  
*Responsible: HR · Timeline: Every December*


## 4. How to Apply for Leave

**4.1 Step 1 – Apply** — Employee sends a leave request to the reporting manager (copy to HR) by email or the leave form, with dates, leave type and reason.  
*Responsible: Employee · Timeline: As per 2.1–2.6*

**4.2 Step 2 – Approve / Reject** — Manager approves or rejects, considering workload and team availability.  
*Responsible: Manager · Timeline: Within 1 working day*

**4.3 Step 3 – Record** — HR enters the request in the Leave & Attendance sheet with status (Pending / Approved / Rejected). Balance updates automatically.  
*Responsible: HR · Timeline: Same day*

**4.4 Unplanned Leave** — For sudden illness or emergencies, inform the manager by phone/message before 10:00 AM and regularise the leave on return.  
*Responsible: Employee · Timeline: Same day*


## 5. Attendance Rules

**5.1 Office Hours** — Office hours are 9:30 AM to 6:30 PM (Monday to Saturday), with a 1-hour lunch break.  
*Responsible: All Employees*

**5.2 Late Coming** — Arriving more than 15 minutes late 3 times in a month = half-day leave deducted.  
*Responsible: HR · Timeline: Monthly*

**5.3 Half Day** — Working less than 4 hours in a day is treated as a half day.  
*Responsible: HR*

**5.4 Missed Attendance** — Missed punch / attendance must be regularised with manager approval within 2 working days.  
*Responsible: Employee / Manager · Timeline: Within 2 days*

**5.5 Field Staff** — Sales and field staff must share their daily visit plan and location / visit report as attendance proof.  
*Responsible: Field Staff / Manager · Timeline: Daily*


## 6. Special Situations

**6.1 Unauthorised Absence** — Absence without approval is Loss of Pay. Absence of 3 or more consecutive days without information leads to a show-cause notice; 7 days or more may be treated as absconding.  
*Responsible: HR*

**6.2 Leave During Probation** — Employees on probation (6 months) may take Casual and Sick Leave only. Earned Leave accrues but can be used after confirmation.  
*Responsible: HR*

**6.3 Leave During Notice Period** — Leave during the notice period needs manager approval. EL cannot be adjusted against the notice period unless the Director approves.  
*Responsible: HR / Director*

**6.4 Misuse of Leave** — False reasons or fake medical certificates are treated as misconduct.  
*Responsible: HR*


## 7. Responsibilities

**7.1 Employee** — Plan leave in advance, apply on time and hand over work before going on leave.  
*Responsible: Employee*

**7.2 Manager** — Approve or reject on time and make sure work is covered.  
*Responsible: Manager*

**7.3 HR** — Maintain the leave register, balances and holiday list; share balance with employees on request.  
*Responsible: HR*$q$, 2),
  ($q$HR-03$q$, $q$Performance Management (KRA) Policy$q$, $q$How KRAs are set, scored and reviewed. Scores and ratings are calculated in the KRA Performance sheet.$q$, $q$## 1. Purpose & Scope

**1.1 Purpose** — To link every employee's work to company goals, measure performance objectively and use it for confirmation, increments, incentives and growth.  
*Responsible: HR*

**1.2 Scope** — All employees, including those on probation. New joiners get KRAs within 15 days of joining.  
*Responsible: HR / Manager*


## 2. Review Cycle

**2.1 Quarterly Reviews** — Q1: Jan–Mar, Q2: Apr–Jun, Q3: Jul–Sep, Q4: Oct–Dec. KRAs are set at the start of each quarter and reviewed at the end.  
*Responsible: Manager / HR · Timeline: Every quarter*

**2.2 Annual Appraisal** — The annual rating is the average of the 4 quarterly final scores. Appraisal and increments are decided in January.  
*Responsible: HR / Director · Timeline: January*


## 3. Setting KRAs

**3.1 Number of KRAs** — Each employee has 4–6 KRAs per quarter.  
*Responsible: Manager*

**3.2 Weightage** — Total weightage must be exactly 100%. Each KRA should carry at least 10% and at most 40%. The KRA Performance sheet flags if weightage is not 100%.  
*Responsible: Manager*

**3.3 SMART Targets** — Every KRA must be Specific, Measurable, Achievable, Relevant and Time-bound — with a clear number target (e.g. 40 school demos, 15 conversions).  
*Responsible: Manager / Employee*

**3.4 Agreement** — KRAs are discussed with the employee, agreed by both and entered in the KRA Performance sheet.  
*Responsible: Manager · Timeline: Within first 5 days of quarter*


## 4. Sample KRAs by Department

**4.1 Sales / Field Sales** — Schools visited, demos given, appointments booked, conversions (schools onboarded), revenue collected, CRM updated daily.  
*Responsible: Sales Manager*

**4.2 Marketing / Digital** — Leads generated, cost per lead, social media followers & engagement, campaigns launched, mailing response rate, website traffic.  
*Responsible: Marketing Lead*

**4.3 Telecalling** — Calls made per day, connected calls, interested schools, appointments fixed, follow-ups completed.  
*Responsible: Sales Manager*

**4.4 Technology** — Features delivered on time, bugs fixed / bug rate, app uptime, code review completion, documentation.  
*Responsible: Tech Lead*

**4.5 Operations / HR / Admin** — Joining & exit checklists completed on time, payroll accuracy, compliance deadlines met, vendor turnaround time.  
*Responsible: HR / Director*


## 5. Scoring Method

**5.1 Achievement %** — Achievement % = Actual Achievement ÷ Target for each KRA.  
*Responsible: System (KRA sheet)*

**5.2 Cap** — Achievement is capped at 120% per KRA, so one KRA cannot hide poor performance in others.  
*Responsible: System (KRA sheet)*

**5.3 Weighted Score** — Weighted Score = MIN(Achievement %, Cap) × Weightage. Final Score % = total of weighted scores. All calculated automatically in the KRA Performance sheet.  
*Responsible: System (KRA sheet)*


## 6. Rating Scale

**6.1 Outstanding** — Final score 110% and above.

**6.2 Exceeds Expectations** — Final score 100% to below 110%.

**6.3 Meets Expectations** — Final score 80% to below 100%.

**6.4 Below Expectations** — Final score 60% to below 80%.

**6.5 Needs Improvement** — Final score below 60% — Performance Improvement Plan (PIP) applies.


## 7. Review Process

**7.1 Step 1 – Self Assessment** — Employee enters actual achievement with proof (reports, CRM data).  
*Responsible: Employee · Timeline: By 5th of month after quarter*

**7.2 Step 2 – Manager Review** — Manager verifies achievement, adds remarks and discusses with the employee.  
*Responsible: Manager · Timeline: By 10th*

**7.3 Step 3 – HR Consolidation** — HR checks all entries, weightage and ratings in the KRA Performance sheet.  
*Responsible: HR · Timeline: By 15th*

**7.4 Step 4 – Director Moderation** — Director reviews ratings across teams for fairness and approves.  
*Responsible: Director · Timeline: By 20th*

**7.5 Step 5 – Feedback** — Manager shares the final rating and improvement points with the employee.  
*Responsible: Manager · Timeline: By 25th*


## 8. Outcomes

**8.1 Increment (Indicative)** — Outstanding: 15–20%, Exceeds: 10–15%, Meets: 6–10%, Below: 0–5%, Needs Improvement: no increment. Final increment depends on company performance and Director approval.  
*Responsible: Director*

**8.2 Confirmation** — A KRA score of 80% or above during probation is expected for confirmation.  
*Responsible: Manager / HR*

**8.3 Performance Improvement Plan** — A final score below 60% leads to a 60-day PIP with clear targets and fortnightly reviews. If there is no improvement, separation may follow as per notice terms.  
*Responsible: Manager / HR · Timeline: 60 days*

**8.4 Incentives** — Sales incentives, if any, are paid as per the separate incentive scheme linked to KRA achievement.  
*Responsible: Director / Accounts*


## 9. Responsibilities

**9.1 Manager** — Set fair KRAs on time, review honestly and give regular feedback.  
*Responsible: Manager*

**9.2 Employee** — Understand KRAs, track own progress and submit self-assessment with proof.  
*Responsible: Employee*

**9.3 HR** — Run the cycle, maintain the KRA sheet, ensure deadlines and fairness.  
*Responsible: HR*$q$, 3),
  ($q$HR-04$q$, $q$Exit & Full-and-Final Settlement Policy$q$, $q$Resignation, notice period, exit clearance and FnF rules. Track each exit and calculate FnF in the Exit & FnF sheet.$q$, $q$## 1. Purpose & Scope

**1.1 Purpose** — To make every exit smooth and fair — proper handover, return of company assets and data, revocation of access, and a correct and timely Full-and-Final (FnF) settlement.  
*Responsible: HR*

**1.2 Scope** — All employees, interns and consultants leaving BoticX Labs for any reason.  
*Responsible: HR*


## 2. Types of Separation

**2.1 Resignation** — Employee chooses to leave by giving written notice.  
*Responsible: Employee*

**2.2 Termination** — Company ends employment for poor performance (after PIP), misconduct or breach of policy / NDA. Misconduct cases follow a show-cause notice and enquiry.  
*Responsible: HR / Director*

**2.3 End of Contract / Internship** — Employment ends on the contract or internship end date.  
*Responsible: HR*

**2.4 Absconding** — Employee absent for 7 or more days without information, after show-cause notices to the registered address and email.  
*Responsible: HR*


## 3. Notice Period

**3.1 Notice Period** — Notice period is 30 days after confirmation and 15 days during probation, from the date the resignation is submitted.  
*Responsible: HR*

**3.2 Shortfall Recovery** — If notice is not fully served, salary for the shortfall days (Monthly Gross ÷ days in the month × shortfall days) is recovered in the FnF. The Director may waive this.  
*Responsible: HR / Director*

**3.3 Early Release / Buyout** — An early release can be approved by the Director after handover is complete. The company may also ask the employee to leave earlier and pay salary in lieu of notice.  
*Responsible: Director*


## 4. Resignation Process

**4.1 Step 1 – Submit Resignation** — Employee emails the resignation to the reporting manager with a copy to HR.  
*Responsible: Employee · Timeline: Day 0*

**4.2 Step 2 – Discussion** — Manager discusses reasons and retention options, if any.  
*Responsible: Manager · Timeline: Within 2 working days*

**4.3 Step 3 – Acceptance** — HR sends the acceptance email confirming the Last Working Day (LWD).  
*Responsible: HR · Timeline: Within 3 working days*

**4.4 Step 4 – Update Records** — HR updates Employee Master status to 'On Notice' and opens a row in the Exit & FnF sheet.  
*Responsible: HR · Timeline: Same day as acceptance*

**4.5 Step 5 – Handover Plan** — Manager prepares a handover plan: pending work, files, client / school contacts, passwords transferred to the company.  
*Responsible: Manager / Employee · Timeline: First week of notice*


## 5. Exit Checklist (Clearance)

**5.1 Knowledge Handover** — All work, documents, code, leads and client / school details handed over to the nominated person.  
*Responsible: Manager · Timeline: 3 days before LWD*

**5.2 Laptop & Equipment Return** — Laptop, charger, phone / SIM and other assets returned in working condition and checked by IT / Admin.  
*Responsible: IT / Admin · Timeline: On LWD*

**5.3 ID & Access Cards** — ID card, access cards and keys returned.  
*Responsible: Admin · Timeline: On LWD*

**5.4 Email & Tool Access Revoked** — Email, Drive, CRM, social media and all tool access revoked; data backed up and mail forwarding set to the manager.  
*Responsible: IT / Admin · Timeline: On LWD (end of day)*

**5.5 Confidentiality Reminder** — Employee signs a declaration that no company data is retained and NDA / IP obligations continue after exit.  
*Responsible: HR · Timeline: On LWD*

**5.6 Exit Interview** — HR records the reason for leaving and feedback to improve.  
*Responsible: HR · Timeline: Last week*

**5.7 Accounts / Dues Clearance** — Pending advances, imprest, loans and reimbursement claims settled.  
*Responsible: Accounts · Timeline: On LWD*

**5.8 Relieving & Experience Letter** — Issued after all clearances are complete.  
*Responsible: HR · Timeline: With FnF*

**5.9 PF Exit / Transfer** — Employee is guided to transfer PF to the new employer or withdraw as per rules (UAN).  
*Responsible: HR · Timeline: Within 7 days of LWD*


## 6. Full-and-Final (FnF) Settlement

**6.1 Payable – Salary** — Salary for days worked in the last month that has not been paid.  
*Responsible: Accounts*

**6.2 Payable – Leave Encashment** — Unused Earned Leave balance × (Monthly Basic ÷ 26).  
*Responsible: Accounts*

**6.3 Payable – Others** — Approved pending reimbursements, and bonus / incentive if eligible as per scheme.  
*Responsible: Accounts*

**6.4 Recovery – Notice Shortfall** — As per 3.2, unless waived by the Director.  
*Responsible: Accounts*

**6.5 Recovery – Assets & Advances** — Value of unreturned or damaged assets, pending advances and excess leave taken.  
*Responsible: Accounts*

**6.6 Calculation** — Net FnF = Salary + Leave Encashment + Other Payables − Notice Recovery − Other Recoveries. Calculated automatically in the Exit & FnF sheet.  
*Responsible: System (Exit & FnF sheet)*

**6.7 Timeline** — FnF is paid by bank transfer within 30 days of the LWD, after all clearances. Note: under the Code on Wages, 2019, final wages may be due within 2 working days of separation — confirm the applicable timeline with your CA / legal advisor.  
*Responsible: HR / Accounts · Timeline: Within 30 days (check law)*


## 7. Documents Issued at Exit

**7.1 Exit Documents** — Resignation acceptance letter, FnF statement, Relieving Letter, Experience Letter, and Form 16 (issued by June for the financial year).  
*Responsible: HR / Accounts*


## 8. Special Cases

**8.1 Termination / Absconding** — Relieving and experience letters are issued only after clearance. Unreturned assets and dues are recovered as per law.  
*Responsible: HR / Director*

**8.2 Post-Exit Obligations** — Confidentiality continues after exit. As per the NDA, the employee must not solicit company clients / schools or employees for 12 months.  
*Responsible: Employee*


## 9. Responsibilities

**9.1 HR** — Acceptance, records, exit checklist, exit interview, letters and FnF coordination.  
*Responsible: HR*

**9.2 Manager** — Handover plan and confirmation that handover is complete.  
*Responsible: Manager*

**9.3 IT / Admin** — Asset collection and access revocation.  
*Responsible: IT / Admin*

**9.4 Accounts** — Dues clearance and FnF payment.  
*Responsible: Accounts*$q$, 4),
  ($q$HR-05$q$, $q$Employee Insurance Policy$q$, $q$Group Health (GMC), Personal Accident (GPA) and claims process. Track each employee's cover in the Insurance sheet.$q$, $q$## 1. Purpose & Scope

**1.1 Purpose** — To protect employees and their families against medical emergencies, accidents and loss of life, and to define how insurance cover is given, renewed and claimed.  
*Responsible: HR*

**1.2 Scope** — All confirmed and probationary full-time employees. Interns and consultants are covered only if stated in their contract.  
*Responsible: HR*


## 2. Insurance Covers

**2.1 Group Health Insurance (GMC)** — Covers hospitalisation of the employee, spouse and up to 2 children. Suggested sum insured: ₹3,00,000 per family per year (floater). Includes pre- and post-hospitalisation and day-care procedures as per the insurer's terms.  
*Responsible: HR / Director*

**2.2 Group Personal Accident (GPA)** — Covers accidental death and permanent / temporary disability of the employee, 24×7 worldwide. Suggested sum insured: 3 times annual CTC or ₹10,00,000, whichever is lower.  
*Responsible: HR / Director*

**2.3 Term Life (Optional)** — Group term life cover may be provided at the Director's discretion for senior roles.  
*Responsible: Director*

**2.4 ESIC Employees** — Employees covered under ESIC (gross up to the ESIC limit in HR Settings) get medical benefits through ESIC. GMC may still be provided as an additional benefit.  
*Responsible: HR / Accounts*

**2.5 Premium Sharing** — The company pays 100% of the premium for the employee. Adding parents (if the policy allows) is optional, and that extra premium is deducted from salary.  
*Responsible: HR / Accounts*


## 3. Enrolment

**3.1 New Joiners** — HR enrols new employees within 30 days of joining (or at the next policy addition window). Cover starts from the date the insurer confirms.  
*Responsible: HR · Timeline: Within 30 days*

**3.2 Details Required** — Employee name, date of birth, gender, dependants' names and dates of birth, and nominee details.  
*Responsible: Employee · Timeline: At joining*

**3.3 Mid-year Changes** — Marriage or childbirth: inform HR within 30 days to add the spouse or child.  
*Responsible: Employee · Timeline: Within 30 days*

**3.4 E-cards** — HR shares the insurer / TPA e-card and the list of network hospitals after enrolment. Status is tracked in the Insurance sheet.  
*Responsible: HR · Timeline: After enrolment*


## 4. Claims Process

**4.1 Cashless (Network Hospital)** — Show the e-card at the hospital TPA desk. For planned admission, get pre-authorisation 48 hours in advance; for emergencies, within 24 hours of admission. Inform HR.  
*Responsible: Employee / HR · Timeline: 48 h planned / 24 h emergency*

**4.2 Reimbursement (Non-network)** — Pay at the hospital and submit the claim form, original bills, discharge summary, reports and prescriptions to the TPA through HR.  
*Responsible: Employee / HR · Timeline: Within 30 days of discharge*

**4.3 Accident Claims (GPA)** — Report the accident to HR immediately with the FIR / medical reports as applicable. HR files the claim with the insurer.  
*Responsible: Employee / HR · Timeline: Within 7 days*

**4.4 HR Support** — HR follows up with the TPA / insurer until the claim is settled and keeps the employee informed.  
*Responsible: HR · Timeline: Ongoing*


## 5. Renewal & Exit

**5.1 Renewal** — HR reviews the policy and gets at least 3 quotes 30 days before expiry. The Insurance sheet shows 'Renew Soon' automatically. The Director approves renewal.  
*Responsible: HR / Director · Timeline: Start 30 days before expiry*

**5.2 Exit** — Cover ends on the Last Working Day. HR removes the employee from the policy, and the employee may port the cover to an individual policy if the insurer allows.  
*Responsible: HR · Timeline: On LWD*


## 6. Rules

**6.1 Fraud** — Any false or inflated claim is treated as serious misconduct and may lead to termination.  
*Responsible: HR*

**6.2 Insurer Terms** — Cover, exclusions and limits are as per the actual policy document issued by the insurer, which prevails over this policy.  
*Responsible: HR*$q$, 5),
  ($q$HR-06$q$, $q$Prevention of Sexual Harassment (POSH) Policy$q$, $q$As per the POSH Act, 2013. Fill in the Internal Committee member names in row 3.2 before approval.$q$, $q$## 1. Purpose & Commitment

**1.1 Purpose** — BoticX Labs is committed to a safe and respectful workplace, free from sexual harassment, as required by the Sexual Harassment of Women at Workplace (Prevention, Prohibition and Redressal) Act, 2013 (POSH Act).  
*Responsible: Director*

**1.2 Scope** — Applies to all employees, interns, consultants, visitors and vendors — at the office, field visits (schools), client sites, travel, company events and online / WhatsApp / email communication.  
*Responsible: All*


## 2. What is Sexual Harassment

**2.1 Definition** — Any unwelcome act or behaviour (direct or implied) such as physical contact or advances, a demand or request for sexual favours, sexually coloured remarks, showing pornography, or any other unwelcome physical, verbal or non-verbal conduct of a sexual nature.

**2.2 Also Includes** — Implied or explicit promise of preferential treatment or threat of detrimental treatment in employment, interfering with work, or creating an intimidating, offensive or hostile work environment.


## 3. Internal Committee (IC)

**3.1 Constitution** — The company constitutes an Internal Committee as required by the Act: a Presiding Officer (a senior woman employee), at least 2 employee members, and 1 external member from an NGO or a person familiar with women's issues. At least half the members must be women.  
*Responsible: Director · Timeline: Within 30 days of approval*

**3.2 IC Members** — Presiding Officer: [Name, Contact] | Member: [Name, Contact] | Member: [Name, Contact] | External Member: [Name, Contact]. Display these names on the office notice board.  
*Responsible: HR · Timeline: Fill before approval*

**3.3 Tenure** — Members hold office for up to 3 years.  
*Responsible: Director*

**3.4 Small Team Note** — If the company has fewer than 10 employees, complaints go to the Local Committee (LC) set up by the District Officer, Ghaziabad.  
*Responsible: HR*


## 4. Complaint Process

**4.1 Step 1 – File Complaint** — The aggrieved woman submits a written complaint (email or letter) to any IC member within 3 months of the incident (extendable by 3 more months for valid reasons).  
*Responsible: Complainant · Timeline: Within 3 months*

**4.2 Step 2 – Conciliation (Optional)** — If the complainant requests, the IC may try conciliation. No monetary settlement is allowed.  
*Responsible: IC*

**4.3 Step 3 – Inquiry** — The IC sends a copy of the complaint to the respondent within 7 days; the respondent replies within 10 days. The IC hears both sides and witnesses, following natural justice.  
*Responsible: IC · Timeline: Inquiry within 90 days*

**4.4 Step 4 – Report** — The IC gives its findings and recommendations to the employer within 10 days of completing the inquiry.  
*Responsible: IC · Timeline: Within 10 days*

**4.5 Step 5 – Action** — The employer acts on the recommendations within 60 days.  
*Responsible: Director · Timeline: Within 60 days*

**4.6 Interim Relief** — During the inquiry, the IC may recommend transfer, leave (up to 3 months) or other relief for the complainant.  
*Responsible: IC / Director*


## 5. Penalties

**5.1 Proven Harassment** — Written warning, censure, withholding of increment or promotion, deduction from salary for compensation, suspension or termination, as recommended by the IC.  
*Responsible: Director*

**5.2 False / Malicious Complaint** — Action may be taken against a complaint proven to be deliberately false. Inability to prove a complaint is NOT treated as a false complaint.  
*Responsible: Director*


## 6. Confidentiality & Protection

**6.1 Confidentiality** — The identity of the complainant, respondent and witnesses, and all inquiry details, are kept strictly confidential and may not be shared or published.  
*Responsible: IC / HR*

**6.2 No Retaliation** — Any victimisation or retaliation against a complainant or witness is serious misconduct.  
*Responsible: All*


## 7. Awareness & Compliance

**7.1 Training** — All employees attend POSH awareness training at joining and once a year; IC members attend an orientation.  
*Responsible: HR · Timeline: Yearly*

**7.2 Annual Report** — The IC prepares an annual report (number of complaints received and disposed of) and submits it to the employer and the District Officer. The number of cases is also disclosed in the annual report.  
*Responsible: IC / HR · Timeline: Every year (calendar year)*

**7.3 Display** — This policy, IC members' names and penalties are displayed at the office.  
*Responsible: HR · Timeline: Always*$q$, 6)
on conflict (code) do nothing;

insert into public.holidays (holiday_date, name, region_id, is_optional, note)
select v.d::date, v.n, r.id, v.opt, v.note from (values
  ('2026-12-24', $q$Dhanya Purnima / Udhauli / Yomari Punhi$q$, 'NP', false, $q$Nepal Govt list 2083 BS (Poush 9)$q$),
  ('2026-12-25', $q$Christmas Day$q$, null, false, $q$Nepal Govt list 2083 BS; India gazetted holiday$q$),
  ('2026-12-30', $q$Tamu Lhosar$q$, 'NP', false, $q$Nepal Govt list 2083 BS (Poush 15)$q$),
  ('2027-01-11', $q$Prithvi Jayanti / National Unity Day$q$, 'NP', false, $q$Nepal Govt list 2083 BS (Poush 27)$q$),
  ('2027-01-15', $q$Maghe Sankranti$q$, 'NP', false, $q$Nepal Govt list 2083 BS (Magh 1)$q$),
  ('2027-01-26', $q$Republic Day$q$, 'IN', false, $q$India DoPT gazetted list 2027$q$),
  ('2027-01-30', $q$Martyrs' Day (Sahid Diwas)$q$, 'NP', false, $q$Nepal Govt list 2083 BS (Magh 16) - falls on Saturday$q$),
  ('2027-02-07', $q$Sonam Lhosar$q$, 'NP', false, $q$Nepal Govt list 2083 BS (Magh 24) - falls on Sunday$q$),
  ('2027-02-11', $q$Basanta Panchami / Saraswati Puja$q$, 'NP', true, $q$Educational institutions only - set to Yes if your office closes$q$),
  ('2027-02-19', $q$Prajatantra Diwas (Democracy Day)$q$, 'NP', false, $q$Nepal Govt list 2083 BS (Falgun 7)$q$),
  ('2027-03-06', $q$Maha Shivaratri$q$, 'NP', false, $q$Nepal Govt list 2083 BS (Falgun 22) - falls on Saturday$q$),
  ('2027-03-08', $q$International Women's Day$q$, 'NP', false, $q$Nepal Govt list 2083 BS (Falgun 24) - check if your office gives it to all staff$q$),
  ('2027-03-09', $q$Gyalpo Lhosar$q$, 'NP', false, $q$Nepal Govt list 2083 BS (Falgun 25)$q$),
  ('2027-03-10', $q$Id-ul-Fitr$q$, 'IN', false, $q$India DoPT gazetted list 2027 (may shift with moon sighting)$q$),
  ('2027-03-21', $q$Fagu Purnima / Holi (Hill)$q$, 'NP', false, $q$Nepal Govt list 2083 BS (Chaitra 7) - falls on Sunday$q$),
  ('2027-03-22', $q$Fagu Purnima (Terai districts)$q$, 'NP', true, $q$Terai districts only - set to Yes if staff are in the Terai$q$),
  ('2027-03-23', $q$Holi$q$, 'IN', false, $q$India DoPT gazetted list 2027$q$),
  ('2027-03-26', $q$Good Friday$q$, 'IN', false, $q$India DoPT gazetted list 2027$q$),
  ('2027-04-06', $q$Ghode Jatra (Kathmandu Valley)$q$, 'NP', true, $q$Kathmandu Valley only - set to Yes if office is in the valley$q$),
  ('2027-04-14', $q$Nepali New Year 2084$q$, 'NP', false, $q$TENTATIVE - Nepal 2084 BS list not yet published$q$),
  ('2027-04-15', $q$Ram Navami$q$, null, false, $q$India DoPT gazetted list 2027; Nepal date TENTATIVE$q$),
  ('2027-04-19', $q$Mahavir Jayanti$q$, 'IN', false, $q$India DoPT gazetted list 2027$q$),
  ('2027-05-01', $q$Labour Day$q$, 'NP', false, $q$TENTATIVE - Nepal 2084 BS list not yet published (Saturday)$q$),
  ('2027-05-17', $q$Id-ul-Zuha (Bakrid)$q$, 'IN', false, $q$India DoPT gazetted list 2027 (may shift with moon sighting)$q$),
  ('2027-05-20', $q$Buddha Jayanti / Buddha Purnima$q$, null, false, $q$India DoPT gazetted list 2027; Nepal date TENTATIVE$q$),
  ('2027-05-29', $q$Republic Day (Ganatantra Diwas)$q$, 'NP', false, $q$TENTATIVE - Jestha 15, 2084 BS (Saturday)$q$),
  ('2027-06-16', $q$Muharram$q$, 'IN', false, $q$India DoPT gazetted list 2027 (may shift with moon sighting)$q$)
) as v(d, n, rc, opt, note) left join public.regions r on r.code = v.rc
on conflict do nothing;

-- India national holidays later in 2027 (HR "Holiday List 2027"). Festival dates (Raksha Bandhan,
-- Janmashtami, Dussehra, Diwali, Bhai Dooj) must be added once the official 2027 list is confirmed.
insert into public.holidays (holiday_date, name, region_id, is_optional, note)
select v.d::date, v.n, r.id, v.opt, v.note from (values
  ('2027-01-01', 'New Year''s Day',   'IN', true,  'Optional holiday – employee may choose'),
  ('2027-08-15', 'Independence Day',  'IN', false, 'National (falls on Sunday)'),
  ('2027-10-02', 'Gandhi Jayanti',    'IN', false, 'National'),
  ('2027-12-25', 'Christmas',         null, false, 'Festival')
) as v(d, n, rc, opt, note) left join public.regions r on r.code = v.rc
on conflict do nothing;

-- Allocate current-year balances for any employees that already exist
select public._allocate_leave_balances(extract(year from public.local_today())::int);
