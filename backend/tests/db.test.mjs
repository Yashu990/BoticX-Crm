// End-to-end tests of the database layer on an in-process Postgres (PGlite).
// Run: npm run test:db        (dates assume "today" is in December 2026; see TODAY below)
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = process.argv[2] ?? fileURLToPath(new URL("..", import.meta.url));
const db = new PGlite();
let pass = 0, fail = 0;
const ok = (cond, msg, extra) => {
  if (cond) { pass++; console.log("  ✔", msg); }
  else { fail++; console.log("  ✘", msg, extra !== undefined ? JSON.stringify(extra) : ""); }
};

await db.exec(fs.readFileSync(new URL("./supabase-stubs.sql", import.meta.url), "utf8"));
const migDir = path.join(root, "supabase/migrations");
for (const f of fs.readdirSync(migDir).sort()) {
  try { await db.exec(fs.readFileSync(path.join(migDir, f), "utf8")); console.log("applied", f); }
  catch (e) { console.error("MIGRATION FAILED", f, e.message); process.exit(1); }
}
try { await db.exec(fs.readFileSync(path.join(root, "supabase/seed.sql"), "utf8")); console.log("seed applied"); }
catch (e) { console.error("SEED FAILED", e.message); process.exit(1); }

const U = {
  admin: "00000000-0000-0000-0000-00000000000a", hr: "00000000-0000-0000-0000-00000000000b",
  mgr: "00000000-0000-0000-0000-00000000000c",   emp1: "00000000-0000-0000-0000-00000000000d",
  acct: "00000000-0000-0000-0000-00000000000e",  emp2: "00000000-0000-0000-0000-00000000000f",
  np: "00000000-0000-0000-0000-000000000010",    intern: "00000000-0000-0000-0000-000000000011",
};

async function as(uid, sql, params = []) {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claim.role', $2, false)",
    [uid === "anon" ? "" : uid ?? "", uid === "anon" ? "anon" : uid ? "authenticated" : ""]);
  if (uid === "anon") await db.exec("set role anon");
  else if (uid) await db.exec("set role authenticated");
  try { return (await db.query(sql, params)).rows; }
  finally { await db.exec("reset role"); }
}
async function fails(uid, sql, params, pattern, msg) {
  try { await as(uid, sql, params); ok(false, msg + " (expected error, got success)"); }
  catch (e) { ok(!pattern || pattern.test(e.message), `${msg} -> "${e.message}"`); }
}
const sys = (sql, p) => as(null, sql, p);
process.on("uncaughtException", e => { console.error("\nUNEXPECTED ERROR:", e.message, "\n  query:", e.query); process.exit(1); });
process.on("unhandledRejection", e => { console.error("\nUNEXPECTED ERROR:", e.message, "\n  query:", e.query, "\n  params:", JSON.stringify(e.params)); process.exit(1); });
const one = async (uid, sql, p) => (await as(uid, sql, p))[0];

const [{ d: TODAY }] = await sys("select local_today()::text d");
console.log("today (IN):", TODAY);

console.log("\n== Seed");
const regions = Object.fromEntries((await sys("select code, id from regions")).map(r => [r.code, r.id]));
ok(regions.IN && regions.NP, "regions India + Nepal seeded");
ok((await sys("select count(*)::int n from holidays"))[0].n === 31, "31 holidays (India + Nepal) seeded");
ok((await sys("select count(*)::int n from policy_documents"))[0].n === 7, "7 policy documents imported");
ok((await sys("select count(*)::int n from leave_types"))[0].n === 7, "7 leave types (CL SL EL ML PL CO LOP)");
ok((await sys("select count(*)::int n from compliance_items"))[0].n === 17, "17 compliance items");
ok((await sys("select count(*)::int n from letter_templates"))[0].n === 5, "5 letter templates");

console.log("\n== Employees");
for (const [k, id] of Object.entries(U)) if (k !== "emp2") await sys("insert into auth.users(id,email) values ($1,$2)", [id, `${k}@boticx.test`]);
// Bootstrap: only the first login created on an empty install becomes super admin.
{
  const boot = await sys("select r.user_id, e.email, e.emp_code from user_roles r join employees e on e.user_id = r.user_id where r.role = 'super_admin'");
  const first = Object.values(U)[0];
  ok(boot.length === 1 && boot[0].user_id === first, "first login on an empty install becomes super admin (auto employee record)", boot);
  // Reset so the rest of the suite sets up its own employees and roles.
  await sys("delete from user_roles where user_id = $1", [first]);
  await sys("delete from employees where user_id = $1", [first]);
}
const dept = Object.fromEntries((await sys("select name, id from departments")).map(r => [r.name, r.id]));
const mk = async (first, email, doj, opts = {}) =>
  (await sys(`insert into employees(first_name, last_name, email, date_of_joining, department_id, reporting_manager_id,
                                    gender, region_id, employment_type, confirmation_date, date_of_birth)
              values ($1,'Test',$2,$3,$4,$5,$6,$7,coalesce($8,'full_time')::employment_type,$9,'1995-12-20') returning *`,
    [first, email, doj, dept.Technology, opts.mgr ?? null, opts.gender ?? "female", opts.region ?? null, opts.type ?? null, opts.confirmed ?? null]))[0];
const eAdmin = await mk("Admin", "ADMIN@boticx.test", "2024-01-01", { confirmed: "2024-07-01" });
const eHr    = await mk("Hira", "hr@boticx.test", "2024-01-01", { confirmed: "2024-07-01" });
const eMgr   = await mk("Manoj", "mgr@boticx.test", "2024-01-01", { gender: "male", confirmed: "2024-07-01" });
const eEmp1  = await mk("Esha", "emp1@boticx.test", "2025-06-01", { mgr: eMgr.id });
const eAcct  = await mk("Arun", "acct@boticx.test", "2024-01-01", { gender: "male", confirmed: "2024-07-01" });
const eEmp2  = await mk("Ravi", "emp2@boticx.test", "2026-12-10", { mgr: eMgr.id, gender: "male" });
const eNp    = await mk("Sanbi", "np@boticx.test", "2025-01-01", { mgr: eMgr.id, region: regions.NP, confirmed: "2025-07-01" });
const eInt   = await mk("Ishan", "intern@boticx.test", "2026-10-01", { mgr: eMgr.id, gender: "male", type: "intern" });
ok(eAdmin.emp_code === "BTX-001" && eInt.emp_code === "BTX-008", "employee codes auto-generated BTX-001…", [eAdmin.emp_code, eInt.emp_code]);
ok(eAdmin.region_id === regions.IN, "default region India");
ok(eEmp1.probation_end_date === undefined || String(eEmp1.probation_end_date).startsWith("2025-11-30") || new Date(eEmp1.probation_end_date).toISOString().startsWith("2025-11-30"), "probation end = joining + 6 months - 1 day", eEmp1.probation_end_date);
ok(eAdmin.user_id === U.admin, "auto-linked to login by email (case-insensitive)");
await sys("insert into user_roles(user_id, role) values ($1,'super_admin'),($2,'hr'),($3,'manager'),($4,'accounts')", [U.admin, U.hr, U.mgr, U.acct]);
await sys("insert into auth.users(id,email) values ($1,'emp2@boticx.test')", [U.emp2]);
ok((await sys("select user_id from employees where id=$1", [eEmp2.id]))[0].user_id === U.emp2, "invite login links to employee");
ok((await sys("select count(*)::int n from user_roles where user_id=$1 and role='super_admin'", [U.emp2]))[0].n === 0, "later logins are NOT made super admin");
ok((await sys("select count(*)::int n from employee_checklist_items where employee_id=$1 and kind='joining'", [eEmp1.id]))[0].n === 17, "17-item joining checklist created");
const bal = async (emp, code, year = 2026) => (await sys(`select b.* from leave_balances b join leave_types t on t.id=b.leave_type_id where b.employee_id=$1 and t.code=$2 and b.year=$3`, [emp, code, year]))[0];
ok(Number((await bal(eEmp2.id, "CL")).allocated) === 1, "December joiner CL pro-rated to 1");
ok(!(await bal(eInt.id, "EL")) && (await bal(eInt.id, "CL")), "intern gets CL/SL but no EL");

console.log("\n== Visibility (RLS)");
ok((await as(U.emp1, "select * from employees")).length === 8, "employee sees directory");
ok((await as(U.emp1, "select * from employee_sensitive")).length === 1, "employee sees only own sensitive row");
ok((await as(U.acct, "select * from employee_sensitive")).length === 8, "accounts sees bank details");
await fails("anon", "select * from employees", [], /permission denied/, "anon blocked from tables");
await fails("anon", "select public.dashboard_summary()", [], /permission denied/, "anon blocked from RPCs");
ok((await as(U.emp1, "update employees set first_name='X' where id=$1 returning id", [eEmp1.id])).length === 0, "employee cannot edit employees");
await fails(U.hr, "insert into user_roles(user_id, role) values ($1,'super_admin')", [U.emp1], /row-level security/, "HR cannot grant super_admin");
ok((await as(U.emp1, "select * from policy_documents")).length === 0, "employees don't see draft policies");
await fails(U.emp1, "select hr_dashboard()", [], /Permission denied/, "employee cannot open HR dashboard");

console.log("\n== Leave rules");
const lt = Object.fromEntries((await sys("select code, id from leave_types")).map(r => [r.code, r.id]));
const apply = (uid, code, s, e, extra = "") => one(uid, `select * from apply_leave($1,$2,$3${extra})`, [lt[code], s, e]);
await fails(U.emp1, "select apply_leave($1,$2,$2)", [lt.CL, TODAY], /1 day\(s\) in advance/, "CL needs 1 day notice");
await fails(U.emp1, "select apply_leave($1,'2026-12-21','2026-12-24')", [lt.CL], /at most 3/, "CL max 3 consecutive days");
const cl = await apply(U.emp1, "CL", "2026-12-21", "2026-12-22");
ok(Number(cl.days) === 2, "CL Mon–Tue = 2 days");
await fails(U.emp1, "select apply_leave($1,'2026-12-28','2026-12-30')", [lt.EL], /after confirmation/, "EL blocked during probation");
await fails(U.mgr, "select apply_leave($1,'2026-12-28','2026-12-28')", [lt.ML], /not applicable/, "Maternity leave not applicable to male employee");
const sl = await apply(U.np, "SL", "2026-12-18", "2026-12-22");
ok(Number(sl.days) === 3 && sl.document_required, "Nepal SL Fri–Tue = 3 days (Sat+Sun off) and needs certificate", sl);
const slIn = await apply(U.mgr, "SL", "2026-12-18", "2026-12-21");
ok(Number(slIn.days) === 3, "India SL Fri–Mon = 3 days (Saturday working)", slIn.days);
await sys("update employees set confirmation_date='2025-12-01' where id=$1", [eEmp1.id]);
await fails(U.emp1, "select apply_leave($1,'2026-12-23','2026-12-23')", [lt.EL], /cannot be combined/, "EL right after CL blocked");
const el = await apply(U.mgr, "EL", "2026-12-28", "2026-12-31");
ok(Number(el.days) === 4, "EL 4 days with 7-day notice (confirmed employee)");
await fails(U.acct, "select apply_leave($1,$2,$3)", [lt.EL, "2026-12-21", "2026-12-23"], /7 day\(s\) in advance/, "EL 3+ days needs 7 days notice");
await fails(U.emp1, "select review_leave($1,true)", [cl.id], /not allowed|own/, "cannot approve own leave");
ok((await as(U.emp2, "select * from leave_requests where employee_id=$1", [eEmp1.id])).length === 0, "colleague cannot see leave");
await as(U.mgr, "select review_leave($1,true)", [cl.id]);
ok(Number((await bal(eEmp1.id, "CL")).used) === 2, "balance used updated on approval");
await as(U.emp1, "select cancel_leave($1)", [cl.id]);
ok(Number((await bal(eEmp1.id, "CL")).used) === 0, "balance restored on cancel");
const cl2 = await apply(U.emp1, "CL", "2026-12-21", "2026-12-22");
await as(U.mgr, "select review_leave($1,true)", [cl2.id]);
const lwp = await apply(U.emp1, "LOP", "2026-12-28", "2026-12-29");
await as(U.mgr, "select review_leave($1,true)", [lwp.id]);
ok(true, "LOP applied + approved");

console.log("\n== EL accrual");
const [{ u: usableOld }] = await sys("select leave_usable($1,$2,2026)::float u", [eMgr.id, lt.EL]);
ok(usableOld === 15, "EL fully accrued by December (12 × 1.25)", usableOld);
const [{ u: usableEmp2 }] = await sys("select leave_usable($1,$2,2026)::float u", [eEmp2.id, lt.EL]);
ok(usableEmp2 === 1.5 || usableEmp2 === 1.25, "December joiner: EL accrued 1 month (≤ pro-rated 1.5)", usableEmp2);

console.log("\n== Comp off");
await fails(U.emp1, "select request_comp_off('2026-12-15')", [], /weekly off or holiday/, "comp off only for non-working day");
const co = await one(U.emp1, "select * from request_comp_off('2026-12-13','Release support')");
ok(co.status === "pending" && String(new Date(co.expires_on).toISOString()).startsWith("2027-01-12"), "comp off for Sunday, expires in 30 days");
await fails(U.emp1, "select apply_leave($1,'2026-12-30','2026-12-30')", [lt.CO], /Insufficient comp off/, "cannot use unapproved comp off");
await as(U.mgr, "select review_comp_off($1,true)", [co.id]);
const coLeave = await apply(U.emp1, "CO", "2026-12-30", "2026-12-30");
await as(U.mgr, "select review_leave($1,true)", [coLeave.id]);
ok((await sys("select used_leave_request_id from comp_off_credits where id=$1", [co.id]))[0].used_leave_request_id === coLeave.id, "comp off credit consumed on approval");

console.log("\n== Attendance");
const ci = await one(U.emp1, "select * from check_in(false,'Office')");
ok(ci.check_in && ci.status === "present", "check-in recorded", { late: ci.is_late });
await fails(U.emp1, "select check_in()", [], /already checked in/, "double check-in blocked");
const co2 = await one(U.emp1, "select * from check_out()");
ok(co2.status === "half_day", "checkout under 4 h = half day");
await sys("update company_settings set wfh_days_per_month = 0");
await fails(U.mgr, "select check_in(true)", [], /Work-from-home limit/, "WFH monthly limit enforced");
await sys("update company_settings set wfh_days_per_month = 4");
await fails(U.emp1, "insert into attendance(employee_id, attendance_date) values ($1,'2026-12-01')", [eEmp1.id], /row-level security/, "employee cannot write attendance");
const reg = await one(U.emp2, "select * from request_regularization($1::date, $2::timestamptz, $3::timestamptz, 'Forgot to punch')",
  [TODAY, `${TODAY} 04:30:00+00`, `${TODAY} 13:30:00+00`]);
await as(U.mgr, "select review_regularization($1,true)", [reg.id]);
ok((await sys("select source from attendance where employee_id=$1", [eEmp2.id]))[0].source === "regularized", "regularization approved → attendance row");
// Late marks for payroll: 3 late days = 0.5 LOP
await as(U.hr, `insert into attendance(employee_id, attendance_date, status, is_late, source) values
  ($1,'2026-12-02','present',true,'manual'),($1,'2026-12-03','present',true,'manual'),($1,'2026-12-04','present',true,'manual')`, [eEmp1.id]);

console.log("\n== Salary structure");
await as(U.hr, `insert into salary_structures(employee_id, effective_from, annual_gross, tds_monthly)
                select id, '2026-01-01', 600000, 500 from employees where emp_code not in ('BTX-003')`);
const ss1 = await one(null, "select * from salary_structures where employee_id=$1", [eEmp1.id]);
ok(Number(ss1.basic) === 25000 && Number(ss1.hra) === 10000 && Number(ss1.special_allowance) === 15000, "auto split: Basic 50%, HRA 40% of Basic, Special rest", ss1);
const [{ salary_breakup: br }] = await as(U.emp1, "select salary_breakup($1)", [ss1.id]);
ok(br.employee_pf === 1800 && br.employer_pf === 1800 && br.employee_esi === 0 && br.monthly_ctc === 51800, "breakup: PF on ₹15k ceiling, no ESIC above ₹21k, CTC", br);
const ssNp = await one(null, "select id from salary_structures where employee_id=$1", [eNp.id]);
const [{ salary_breakup: brNp }] = await as(U.hr, "select salary_breakup($1)", [ssNp.id]);
ok(brNp.currency === "NPR" && brNp.employee_pf === 0, "Nepal: NPR, no Indian PF", brNp);

console.log("\n== Reimbursements");
const claim = await one(U.emp1, `insert into expense_claims(employee_id, expense_date, category, vehicle_mode, km, amount)
                                 values ($1,'2026-12-10','Local Travel','Two-wheeler',50,300) returning *`, [eEmp1.id]);
ok(Number(claim.policy_limit) === 200, "policy limit 50 km × ₹4 = 200");
await fails(U.emp1, "insert into expense_claims(employee_id, expense_date, category, amount, approved_amount) values ($1,'2026-12-10','Other',100,100)", [eEmp1.id], /row-level security/, "employee cannot pre-approve amount");
const appr = await one(U.mgr, "select * from review_expense($1,true)", [claim.id]);
ok(Number(appr.approved_amount) === 200 && appr.pay_month === 12, "approved at policy limit, paid with December payroll");
const late = await one(U.emp1, `insert into expense_claims(employee_id, expense_date, category, amount) values ($1,'2026-10-01','Office Supplies',500) returning *`, [eEmp1.id]);
ok(late.late_submission, "claim after 30 days flagged late");
await fails(U.mgr, "select review_expense($1,true)", [late.id], /HR \/ Accounts approval/, "late claim needs HR/Accounts");

console.log("\n== Payroll");
await fails(U.hr, "insert into payroll_adjustments(employee_id, month, year, type, label, amount) values ($1,12,2026,'earning','Diwali Bonus',5000)", [eEmp1.id], /row-level security/, "HR cannot add a bonus directly");
const advRow = await one(U.acct, "insert into payroll_adjustments(employee_id, month, year, type, label, amount) values ($1,12,2026,'deduction','Advance recovery',100) returning id", [eEmp1.id]);
ok(!!advRow.id, "Accounts can add a deduction (advance recovery)");
await as(U.acct, "delete from payroll_adjustments where id=$1", [advRow.id]);
await fails(U.emp2, "select request_compensation($1,'bonus','Great quarter',null,null,5000,12,2026)", [eEmp1.id], /reporting manager/, "colleague cannot request a bonus");
const bonusReq = await one(U.hr, "select * from request_compensation($1,'bonus','Diwali Bonus',null,null,5000,12,2026)", [eEmp1.id]);
ok(bonusReq.status === "pending", "HR requests a bonus: pending Director approval");
await fails(U.hr, "select review_compensation($1,true)", [bonusReq.id], /Permission denied/, "HR cannot approve a bonus");
await as(U.admin, "select review_compensation($1,true,'OK')", [bonusReq.id]);
ok((await sys("select count(*)::int n from payroll_adjustments where employee_id=$1 and type='earning' and amount=5000", [eEmp1.id]))[0].n === 1, "Director approval adds the bonus to December payroll");
await fails(U.emp1, "select generate_payroll(12,2026)", [], /Permission denied/, "employee cannot run payroll");
await fails(U.hr, "select generate_payroll(12,2026)", [], /Permission denied/, "HR cannot run payroll (prepares inputs only)");
const pin = (await one(U.hr, "select payroll_inputs(12,2026) p")).p;
const pinE1 = pin.rows.find(x => x.employee_id === eEmp1.id);
ok(pinE1 && Number(pinE1.lop_estimate) === 3 && pinE1.has_salary && Number(pinE1.earnings) === 5000, "HR payroll inputs: LOP 3, salary present, approved bonus listed", pinE1 && { lop: pinE1.lop_estimate, earn: pinE1.earnings });
ok(pin.rows.some((r) => Number(r.monthly_gross) > 0) && typeof pin.pending_compensation === "number", "payroll inputs carry monthly gross", pin.rows[0]?.monthly_gross);
{ const [d] = await as(U.hr, "insert into company_documents(title, category, file_path) values ('Leave policy PDF','policies','company/x.pdf') returning id");
  ok(!!d.id && (await as(U.emp1, "select id from company_documents")).length === 0, "HR files company documents; employees cannot list them"); }
const sent = await one(U.hr, "select * from submit_payroll_inputs(12,2026,'All leave approved')");
ok(sent.summary.employees >= 7 && Number(sent.summary.lop_days) >= 3, "HR sends payroll inputs to Accounts", sent.summary);
ok((await as(U.acct, "select * from payroll_input_submissions where month=12 and year=2026")).length === 1, "Accounts sees the submitted inputs");
const gp = (await one(U.acct, "select generate_payroll(12,2026) g")).g;
ok(gp.payslips_generated === 7 && gp.skipped.length === 1, "7 payslips, manager skipped (no salary)", gp);
const p1 = await one(null, "select * from payslips where employee_id=$1", [eEmp1.id]);
console.log("    emp1:", JSON.stringify({ paid: p1.paid_days, lop: p1.lop_days, late: p1.late_marks, gross: p1.gross_earnings, ded: p1.total_deductions, reimb: p1.reimbursements, net: p1.net_pay, cost: p1.employer_cost }));
ok(Number(p1.lop_days) === 3, "LOP = 2 LWP + 0.5 half-day + 0.5 (3 late marks)", p1.lop_days);
ok(Number(p1.reimbursements) === 200 && Number(p1.net_pay) === Number(p1.gross_earnings) - Number(p1.total_deductions) + 200, "approved claim added to net pay");
ok(p1.employer_contributions.some(c => c.code === "pf"), "employer PF recorded");
const pNp = await one(null, "select * from payslips where employee_id=$1", [eNp.id]);
ok(pNp.currency === "NPR" && !pNp.deductions.some(d => d.code === "pf"), "Nepal payslip in NPR without PF", pNp.deductions);
ok(Number(pNp.working_days) === 20, "Nepal working days Dec 2026 = 20 (Sat/Sun off + 3 holidays)", pNp.working_days);
const p2 = await one(null, "select paid_days::float from payslips where employee_id=$1", [eEmp2.id]);
ok(p2.paid_days === 22, "mid-month joiner paid 22 days");
ok((await as(U.emp1, "select * from payslips")).length === 0, "draft payslip hidden from employee");
await fails(U.hr, "select approve_payroll($1)", [gp.payroll_run_id], /Permission denied/, "HR cannot approve payroll");
await fails(U.acct, "select approve_payroll($1)", [gp.payroll_run_id], /Permission denied/, "Accounts cannot approve payroll");
const sub = await one(U.acct, "select * from submit_payroll($1)", [gp.payroll_run_id]);
ok(!!sub.submitted_at, "Accounts submits payroll for Director approval");
await as(U.admin, "select approve_payroll($1)", [gp.payroll_run_id]);
ok((await as(U.emp1, "select * from payslips")).length === 1, "employee sees own payslip after approval");
await fails(null, "update payslips set net_pay=1 where employee_id=$1", [eEmp1.id], /cannot be modified/, "approved payslips locked");
await fails(U.hr, "select mark_payroll_paid($1)", [gp.payroll_run_id], /Permission denied/, "HR cannot mark paid");
const paidRun = await one(U.acct, "select status, payment_reference, payment_date::text pd from mark_payroll_paid($1, '2027-01-07', 'NEFT-REF-123')", [gp.payroll_run_id]);
ok(paidRun.status === "paid" && paidRun.payment_reference === "NEFT-REF-123" && paidRun.pd === "2027-01-07", "paid with payment date and transaction reference", paidRun);
ok((await sys("select status from expense_claims where id=$1", [claim.id]))[0].status === "paid", "claim marked paid with payroll");

console.log("\n== KRA");
const rv = await one(U.mgr, "select * from kra_create_review($1,2026,4)", [eEmp1.id]);
await fails(U.emp2, "select kra_create_review($1,2026,3)", [eEmp1.id], /reporting manager or HR/, "colleague cannot set KRAs");
await as(U.mgr, "select kra_save_items($1,$2)", [rv.id, JSON.stringify([{ title: "Demos", weightage: 50, target: 40 }, { title: "Conversions", weightage: 50, target: 15 }])]);
await fails(U.mgr, "select kra_agree($1)", [rv.id], /4 to 6 KRAs/, "needs 4–6 KRAs");
await as(U.mgr, "select kra_save_items($1,$2)", [rv.id, JSON.stringify([
  { title: "School demos", kpi: "Demos given", weightage: 40, target: 40 },
  { title: "Conversions", weightage: 30, target: 15 },
  { title: "Revenue", weightage: 20, target: 500000 },
  { title: "CRM hygiene", weightage: 10, target: 100 }])]);
await as(U.emp1, "select kra_agree($1)", [rv.id]);
const items = await as(U.emp1, "select id, title from kra_items where review_id=$1 order by sort_order", [rv.id]);
await as(U.emp1, "select kra_self_assess($1,$2,'Good quarter',true)", [rv.id, JSON.stringify([
  { id: items[0].id, actual: 60 }, { id: items[1].id, actual: 12 }, { id: items[2].id, actual: 450000 }, { id: items[3].id, actual: 90 }])]);
await fails(U.emp1, "select kra_manager_review($1,'[]')", [rv.id], /Permission denied/, "employee cannot manager-review");
await as(U.mgr, "select kra_manager_review($1,'[]','Solid')", [rv.id]);
await fails(U.mgr, "select kra_approve($1)", [rv.id], /Permission denied/, "only director approves");
await as(U.hr, "select kra_hr_review($1)", [rv.id]);
const ap = await one(U.admin, "select * from kra_approve($1,'Fair')", [rv.id]);
// 40*min(150,120)% + 30*80% + 20*90% + 10*90% = 48 + 24 + 18 + 9 = 99
ok(Number(ap.final_score) === 99 && ap.rating === "Meets Expectations", "score capped at 120% per KRA → 99% Meets", ap.final_score);
const rvLow = await one(U.hr, "select * from kra_create_review($1,2026,4)", [eEmp2.id]);
await as(U.hr, "select kra_save_items($1,$2)", [rvLow.id, JSON.stringify([25, 25, 25, 25].map((w, i) => ({ title: "K" + i, weightage: w, target: 10 })))]);
await as(U.hr, "select kra_agree($1)", [rvLow.id]);
await as(U.hr, "select kra_manager_review($1,$2)", [rvLow.id, JSON.stringify((await sys("select id from kra_items where review_id=$1", [rvLow.id])).map(r => ({ id: r.id, actual: 5 })))]);
await as(U.hr, "select kra_hr_review($1)", [rvLow.id]);
await as(U.admin, "select kra_approve($1)", [rvLow.id]);
ok((await sys("select count(*)::int n from pips where employee_id=$1", [eEmp2.id]))[0].n === 1, "score < 60% → 60-day PIP created");
ok((await as(U.emp2, "select * from kra_review_scores")).length === 1, "employee sees only own KRA score");

console.log("\n== Exit & FnF");
await as(U.hr, "insert into assets(asset_tag, asset_type, purchase_cost, status, assigned_to) values ('LAP-01','Laptop',45000,'issued',$1)", [eEmp2.id]);
const ex = await one(U.hr, "select * from initiate_exit($1,'resignation','2026-12-01')", [eEmp2.id]);
ok(ex.notice_period_days === 15, "probationer notice period 15 days");
ok((await sys("select status from employees where id=$1", [eEmp2.id]))[0].status === "on_notice", "status → on notice");
ok((await sys("select count(*)::int n from employee_checklist_items where employee_id=$1 and kind='exit'", [eEmp2.id]))[0].n === 10, "exit checklist created");
const fnf = await one(U.acct, "select * from calculate_fnf($1)", [ex.id]);
ok(Number(fnf.other_recoveries) === 45000 && fnf.fnf_status === "calculated", "unreturned laptop recovered in FnF", { net: fnf.net_fnf });
await fails(U.acct, "select approve_fnf($1)", [ex.id], /exit checklist/, "FnF approval needs clearances");
await sys("update employee_checklist_items set status='done' where employee_id=$1 and kind='exit'", [eEmp2.id]);
await as(U.acct, "select approve_fnf($1)", [ex.id]);
await as(U.acct, "select mark_fnf_paid($1)", [ex.id]);
ok((await sys("select status from employees where id=$1", [eEmp2.id]))[0].status === "exited", "FnF paid → employee exited");
const ci1 = (await sys("select id from employee_checklist_items where employee_id=$1 and item_key='policy_ack'", [eEmp1.id]))[0];
const upd = await one(U.emp1, "select * from update_checklist_item($1,'done')", [ci1.id]);
ok(upd.status === "done", "employee ticks own 'Employee' checklist item");
const ci2 = (await sys("select id from employee_checklist_items where employee_id=$1 and item_key='nda'", [eEmp1.id]))[0];
await fails(U.emp1, "select update_checklist_item($1,'done')", [ci2.id], /not responsible/, "employee cannot tick HR items");

console.log("\n== Letters, policies, compliance, insurance");
const [{ render_letter: lt1 }] = await as(U.hr, "select render_letter('appointment',$1)", [eEmp1.id]);
ok(!lt1.body.includes("{{") && lt1.body.includes("Esha Test") && lt1.body.includes("INR 6,21,600"), "appointment letter filled (CTC INR 6,21,600)", lt1.body.slice(0, 120));
await as(U.hr, "select issue_letter('offer',$1)", [eEmp1.id]);
ok((await as(U.emp1, "select * from issued_letters")).length === 1, "employee sees own issued letter");
const pol = (await sys("select id from policy_documents where code='HR-02'"))[0];
await fails(U.hr, "select approve_policy($1)", [pol.id], /Permission denied/, "only director approves policies");
await as(U.admin, "select approve_policy($1)", [pol.id]);
ok((await as(U.emp1, "select * from policy_documents")).length === 1, "employees see approved policy");
await as(U.emp1, "select acknowledge_policy($1)", [pol.id]);
const cal = await as(U.acct, "select name, next_due_date::text d, days_left, alert from compliance_calendar where frequency <> 'as_applicable' order by next_due_date");
ok(cal.length === 14 && cal[0].days_left >= 0, "compliance calendar computes next due dates", cal.slice(0, 3));
const sal = cal.find(c => c.name === "Salary Payment");
await as(U.acct, "select mark_compliance_done(id) from compliance_items where name='Salary Payment'");
const sal2 = await one(U.acct, "select next_due_date::text d from compliance_calendar where name='Salary Payment'");
ok(sal2.d > sal.d, "marking done moves to next period", [sal.d, sal2.d]);
await as(U.hr, "insert into insurance_policies(employee_id, policy_type, annual_premium, start_date, end_date) values ($1,'Group Health (GMC)',12000,'2026-01-10',(current_date + 10))", [eEmp1.id]);
ok((await as(U.hr, "select renewal_status from insurance_register"))[0].renewal_status === "Renew Soon", "insurance 'Renew Soon' within 30 days");

console.log("\n== Dashboards & storage");
const { hr_dashboard: hd } = await one(U.hr, "select hr_dashboard('2026-07-01','2026-12-01','2026-12-01')");
ok(hd.monthly.length === 6 && hd.payroll_snapshot.status === "paid" && hd.alerts.insurance_renew_soon === 1, "HR dashboard works", { totals: hd.totals, alerts: hd.alerts });
const { dashboard_summary: d } = await one(U.mgr, "select dashboard_summary()");
ok(d.headcount === 7 && Array.isArray(d.my_leave_balances), "employee dashboard works", { pending: d.pending_approvals });
await as(U.emp1, "insert into storage.objects(bucket_id,name) values ('employee-documents', $1)", [`${eEmp1.id}/pan.pdf`]);
await fails(U.emp1, "insert into storage.objects(bucket_id,name) values ('employee-documents', $1)", [`${eEmp2.id}/pan.pdf`], /row-level security/, "cannot upload to others' folder");
await fails(U.emp1, "insert into storage.objects(bucket_id,name) values ('payslips', $1)", [`${eEmp1.id}/x.pdf`], /row-level security/, "cannot write payslips bucket");

console.log("\n== Super admin");
await fails(U.hr, "insert into salary_structures(employee_id, effective_from, annual_gross) values ($1,'2027-01-01',700000)", [eEmp1.id], /row-level security/, "HR cannot change an existing salary directly");
const mgrSal = await one(U.hr, "insert into salary_structures(employee_id, effective_from, annual_gross) values ($1,'2026-01-01',900000) returning id", [eMgr.id]);
ok(!!mgrSal.id, "HR can enter an employee's first salary");
const rev = await one(U.mgr, "select * from request_compensation($1,'salary_revision','Promotion',720000,'2027-01-01')", [eEmp1.id]);
ok(rev.status === "pending" && Number(rev.current_annual_gross) === 600000, "manager recommends a revision for a reportee", rev.current_annual_gross);
await fails(U.hr, "select request_compensation($1,'salary_revision','Me',999999,'2027-01-01')", [eHr.id], /yourself/, "nobody requests their own raise");
ok((await as(U.emp1, "select * from compensation_requests")).length === 0, "employee cannot see compensation requests");
await as(U.admin, "select review_compensation($1,true)", [rev.id]);
const newSs = await one(null, "select annual_gross::float g, tds_monthly::float t from salary_structures where employee_id=$1 and effective_from='2027-01-01'", [eEmp1.id]);
ok(newSs?.g === 720000 && newSs.t === 500, "approved revision creates the new salary (TDS carried over)", newSs);
const ar = (await one(U.acct, "select attendance_report('2026-12-01','2026-12-31') r")).r;
const arE1 = ar.find(x => x.employee_id === eEmp1.id);
const liveLate = (await sys("select count(*)::int n from attendance where employee_id=$1 and attendance_date=local_today() and is_late", [eEmp1.id]))[0].n; // today's real check-in is late after 10:15
ok(ar.length >= 7 && arE1.late_marks === 3 + liveLate && Number(arE1.unpaid_leave) === 2, "attendance & leave report", arE1);
await fails(U.mgr, "select attendance_report('2026-12-01','2026-12-31')", [], /Permission denied/, "manager cannot run the company-wide report");
const aud = await as(U.admin, "select actor_name, table_name, action from audit_log_view where table_name in ('compensation_requests','leave_requests') order by id");
ok(aud.length > 0 && aud.some(a => a.actor_name?.startsWith("Admin")), "audit log shows approvals with the person's name", aud.slice(-2));
ok((await as(U.mgr, "select * from audit_log_view")).length === 0 && (await as(U.emp1, "select * from audit_log_view")).length === 0, "managers and employees cannot read the audit log");
await fails(U.hr, "select set_login_active($1,false)", [eEmp2.id], /Permission denied/, "HR cannot deactivate logins");
await fails(U.admin, "select set_login_active($1,false)", [eAdmin.id], /your own login/, "Director cannot lock themselves out");
await as(U.admin, "select set_login_active($1,false)", [eHr.id]);
ok((await sys("select banned_until is not null b from auth.users where id=$1", [U.hr]))[0].b, "deactivated: login blocked");
ok((await as(U.hr, "select my_roles() r")).length === 0 && (await as(U.hr, "select * from employee_sensitive")).length === 0, "deactivated user loses access immediately");
await as(U.admin, "select set_login_active($1,true)", [eHr.id]);
ok((await as(U.hr, "select my_roles() r")).length > 0, "reactivated: access restored");

console.log("\n== HR");
const dr = await one(U.hr, "insert into disciplinary_records(employee_id, kind, subject, details) values ($1,'written_warning','Repeated late arrival','5 late marks in December') returning *", [eEmp1.id]);
ok(dr.status === "open" && !!dr.issued_by, "HR issues a written warning");
ok((await as(U.emp1, "select * from disciplinary_records")).length === 1, "employee sees own warning");
ok((await as(U.emp2, "select * from disciplinary_records")).length === 0, "colleague cannot see it");
ok((await as(U.mgr, "select * from disciplinary_records")).length === 0, "manager cannot see it (HR confidential)");
ok((await as(U.emp1, "update disciplinary_records set status='closed' where id=$1 returning id", [dr.id])).length === 0 && (await sys("select status from disciplinary_records where id=$1", [dr.id]))[0].status === "open", "employee cannot close or edit it");
const ack = await one(U.emp1, "select * from acknowledge_disciplinary($1,'Traffic issues, will improve')", [dr.id]);
ok(!!ack.acknowledged_at && ack.status === "open", "employee acknowledges with a response");
await fails(U.emp2, "select acknowledge_disciplinary($1)", [dr.id], /not found/, "others cannot acknowledge it");
const [{ n: cyc }] = await as(U.hr, "select kra_start_cycle(2027,1) n");
ok(cyc >= 7, "HR starts the Q1 2027 appraisal cycle for every active employee", cyc);
ok((await as(U.hr, "select kra_start_cycle(2027,1) n"))[0].n === 0, "starting the same cycle again adds nothing");
await fails(U.mgr, "select kra_start_cycle(2027,2)", [], /Permission denied/, "manager cannot start a cycle");
const ov = (await one(U.hr, "select overview_dashboard() d")).d;
ok(ov.people.headcount >= 7 && ov.trend.length === 6, "HR overview dashboard works", ov.people);
const act = (await one(U.hr, "select hr_actions() a")).a;
ok(act.disciplinary_open === 1 && typeof act.onboarding_tasks === "number", "HR pending actions", act);
{
  const o = act.onboarding;
  const [{ n: inScope }] = await sys("select count(*)::int n from employees e where public.is_onboarding(e.id)");
  ok(o.not_started + o.in_progress + o.completed + o.confirmed === inScope, "Onboarding pipeline stages are exclusive", { o, inScope });
  const [{ n: oldHands }] = await sys("select count(*)::int n from employees where status='active' and confirmation_date < local_today() - 90 and date_of_joining < local_today() - 90");
  const [{ n: notOb }] = await sys("select count(*)::int n from employees e where status='active' and confirmation_date < local_today() - 90 and date_of_joining < local_today() - 90 and not public.is_onboarding(e.id)");
  ok(oldHands === notOb, "Long-confirmed staff are not counted as onboarding", { oldHands, notOb });
}
await fails(U.acct, "select hr_actions()", [], /Permission denied/, "Accounts cannot open HR actions");
{
  const [job] = await as(U.hr, "insert into job_openings(title, positions) values ('Backend Developer', 2) returning id");
  for (const [n, st] of [["A", "applied"], ["B", "shortlisted"], ["C", "interview"], ["D", "offer"], ["E", "rejected"]])
    await as(U.hr, "insert into candidates(job_id, full_name, stage) values ($1,$2,$3)", [job.id, n, st]);
  const r = (await one(U.hr, "select hr_actions() a")).a.recruitment;
  ok(r.open_positions === 2 && r.applications === 5 && r.shortlisted === 3 && r.interview === 2 && r.offer === 1, "Recruitment pipeline counts", r);
  ok((await as(U.mgr, "select id from candidates")).length === 0, "Managers cannot see candidates");
  ok((await as(U.hr, "select id from audit_logs where table_name='candidates'")).length >= 5, "HR reads the audit log");
}
await as(U.hr, "insert into attendance(employee_id, attendance_date, status, source) values ($1,'2026-12-14','absent','manual') on conflict (employee_id, attendance_date) do update set status='absent', source='manual'", [eEmp2.id]);
ok((await sys("select count(*)::int n from audit_logs where table_name='attendance'"))[0].n >= 1, "HR's manual attendance edit is audited");

console.log("\n== Year rollover");
const [{ n }] = await as(U.hr, "select allocate_leave_balances(2027) n");
const elCf = await bal(eMgr.id, "EL", 2027);
ok(n > 0 && Number(elCf.carried_forward) > 0, "2027 balances allocated with EL carry forward", { n, cf: elCf.carried_forward });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
