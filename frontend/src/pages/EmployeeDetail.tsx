import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Mail, Plus } from "lucide-react";
import { rpc, supabase, unwrap } from "../lib/supabase";
import { useAuth, type Role } from "../lib/auth";
import { useAction, useDepartments, useEmployees, useRegions, empName } from "../lib/data";
import { fmtDate, fmtMoney, titleCase, todayISO } from "../lib/format";
import { Avatar, Badge, Button, Card, Checkbox, DataTable, Empty, Input, Modal, PageHeader, Spinner, Tabs } from "../components/ui";
import { ChecklistPanel, DocumentsPanel } from "../components/EmployeePanels";
import { EmployeeForm, inviteEmployees } from "./Employees";
import { InitiateExitModal } from "./Exits";
import { IssueLetterModal } from "./Letters";
import { RequestCompensationModal } from "./Compensation";
import { DisciplinaryList } from "./Disciplinary";

type Tab = "overview" | "personal" | "salary" | "leave" | "roles" | "documents" | "checklists" | "letters" | "disciplinary";

const SENSITIVE = [
  ["personal_email", "Personal email"], ["blood_group", "Blood group"], ["marital_status", "Marital status"],
  ["current_address", "Current address"], ["permanent_address", "Permanent address"],
  ["emergency_contact_name", "Emergency contact"], ["emergency_contact_relation", "Relation"], ["emergency_contact_phone", "Emergency phone"],
  ["nominee_name", "Nominee"], ["nominee_relation", "Nominee relation"],
  ["pan_number", "PAN"], ["aadhaar_last4", "Aadhaar (last 4 only)"], ["uan_number", "UAN"], ["pf_number", "PF number"], ["esi_number", "ESI number"],
  ["bank_name", "Bank name"], ["account_holder_name", "Account holder"], ["bank_account_number", "Account number"], ["bank_ifsc", "IFSC"], ["bank_branch", "Branch"],
] as const;

function PersonalTab({ id }: { id: string }) {
  const { isHr } = useAuth();
  const q = useQuery({ queryKey: ["employee", id, "sensitive"], queryFn: async () => (unwrap(await supabase.from("employee_sensitive").select("*").eq("employee_id", id).maybeSingle()) ?? {}) as Record<string, any> });
  const [f, setF] = useState<Record<string, any>>({});
  useEffect(() => { if (q.data) setF(q.data); }, [q.data]);
  const save = useAction(async () => {
    const payload = Object.fromEntries(SENSITIVE.map(([k]) => [k, f[k] === "" ? null : f[k] ?? null]));
    unwrap(await supabase.from("employee_sensitive").upsert({ employee_id: id, ...payload }));
  }, { success: "Saved", invalidate: [["employee", id, "sensitive"]] });
  if (q.isLoading) return <Spinner />;
  return (
    <Card>
      <form className="grid gap-4 md:grid-cols-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        {SENSITIVE.map(([k, label]) => <Input key={k} label={label} disabled={!isHr} value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} className={k.includes("address") ? "md:col-span-3" : undefined} maxLength={k === "aadhaar_last4" ? 4 : undefined} pattern={k === "aadhaar_last4" ? "[0-9]{4}" : undefined} />)}
        {isHr && <div className="flex justify-end md:col-span-3"><Button type="submit" loading={save.isPending}>Save</Button></div>}
      </form>
    </Card>
  );
}

function SalaryTab({ id, currency }: { id: string; currency: string }) {
  const { is, isPayroll } = useAuth();
  const director = is("super_admin");
  const [requesting, setRequesting] = useState(false);
  const key = ["employee", id, "salary"];
  const q = useQuery({ queryKey: key, queryFn: async () => unwrap(await supabase.from("salary_structures").select("*").eq("employee_id", id).order("effective_from", { ascending: false })) as any[] });
  const current = q.data?.find((s) => s.effective_from <= todayISO()) ?? q.data?.[0];
  const breakup = useQuery({ queryKey: [...key, "breakup", current?.id], enabled: !!current, queryFn: () => rpc<Record<string, number>>("salary_breakup", { _structure_id: current!.id }) });
  const [form, setForm] = useState<Record<string, any> | null>(null);
  const save = useAction(async () => {
    const f = form!;
    const num = (k: string) => (f[k] === "" || f[k] == null ? 0 : Number(f[k]));
    const payload: Record<string, any> = {
      employee_id: id, effective_from: f.effective_from, auto_split: f.auto_split,
      annual_gross: f.annual_gross ? Number(f.annual_gross) : null,
      pf_applicable: f.pf_applicable, esi_applicable: f.esi_applicable, pt_applicable: f.pt_applicable,
      tds_monthly: num("tds_monthly"), notes: f.notes || null,
    };
    if (!f.auto_split) for (const k of ["basic", "hra", "conveyance", "medical", "special_allowance", "other_allowance"]) payload[k] = num(k);
    unwrap(f.id ? await supabase.from("salary_structures").update(payload).eq("id", f.id) : await supabase.from("salary_structures").insert(payload));
  }, { success: "Salary structure saved", invalidate: [key], onDone: () => setForm(null) });

  const b = breakup.data;
  const count = q.data?.length ?? 0;
  // Director edits freely; HR/Accounts may only enter (and correct) the first salary. Later changes need Director approval.
  const canDirect = director || (isPayroll && count === 0);
  const canEditRow = director || (isPayroll && count === 1);
  const blank = { effective_from: todayISO(), auto_split: true, annual_gross: "", pf_applicable: true, esi_applicable: true, pt_applicable: true, tds_monthly: 0 };
  return (
    <div className="space-y-5">
      {isPayroll && !q.isLoading && (
        <div className="flex flex-wrap items-center justify-end gap-3">
          {!canDirect && <span className="text-sm text-subtle">Salary changes need Director approval.</span>}
          {canDirect
            ? <Button onClick={() => setForm(blank)}><Plus className="h-4 w-4" /> {count === 0 ? "Add starting salary" : "New salary revision"}</Button>
            : <Button onClick={() => setRequesting(true)}><Plus className="h-4 w-4" /> Request revision</Button>}
          {!director && count > 0 && <Button variant="secondary" onClick={() => setRequesting(true)}>Request bonus / incentive</Button>}
        </div>
      )}
      {b && (
        <Card title={`Current structure · effective ${fmtDate(current.effective_from)}`}>
          <div className="grid gap-3 md:grid-cols-4">
            {[["Basic", b.basic], ["HRA", b.hra], ["Special allowance", b.special_allowance], ["Other (conv./medical/other)", Number(b.conveyance ?? 0) + Number(b.medical ?? 0) + Number(b.other_allowance ?? 0)],
              ["Gross / month", b.monthly_gross], ["Employee PF", b.employee_pf], ["Employee ESI", b.employee_esi], ["TDS", b.tds],
              ["Net take-home", b.net_take_home], ["Employer PF", b.employer_pf], ["Employer ESI", b.employer_esi], ["Annual CTC", b.annual_ctc]].map(([k, v]) => (
              <div key={String(k)} className={`rounded-md p-3 ${k === "Net take-home" || k === "Annual CTC" ? "bg-primary text-white" : "bg-surface"}`}><div className="text-xs opacity-75">{k}</div><div className="text-lg font-bold">{fmtMoney(v as number, currency)}</div></div>
            ))}
          </div>
        </Card>
      )}
      <DataTable rows={q.data} loading={q.isLoading} rowKey={(r) => r.id} empty={<Empty title="No salary structure" hint="Add one so this employee is included in payroll." />} onRowClick={canEditRow ? (r) => setForm({ ...r }) : undefined} columns={[
        { key: "e", header: "Effective from", cell: (r) => fmtDate(r.effective_from) },
        { key: "a", header: "Annual gross", cell: (r) => fmtMoney(r.annual_gross, currency) },
        { key: "g", header: "Gross / month", cell: (r) => <b>{fmtMoney(r.gross_monthly, currency)}</b> },
        { key: "s", header: "Split", cell: (r) => r.auto_split ? "Auto (50/40/rest)" : "Manual" },
        { key: "st", header: "Statutory", cell: (r) => [r.pf_applicable && "PF", r.esi_applicable && "ESI", r.pt_applicable && "PT"].filter(Boolean).join(" · ") || "None" },
      ]} />
      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? "Edit salary structure" : "New salary revision"} wide>
        {form && (
          <form className="grid gap-4 md:grid-cols-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
            <Input label="Effective from" type="date" required value={form.effective_from} onChange={(e) => setForm({ ...form, effective_from: e.target.value })} />
            <Input label={`Annual gross (${currency})`} type="number" step="1" value={form.annual_gross ?? ""} onChange={(e) => setForm({ ...form, annual_gross: e.target.value })} hint="Basic 50% · HRA 40% of Basic · Special = rest" />
            <div className="flex items-end"><Checkbox label="Auto-split from annual gross" checked={form.auto_split} onChange={(v) => setForm({ ...form, auto_split: v })} /></div>
            {!form.auto_split && ["basic", "hra", "conveyance", "medical", "special_allowance", "other_allowance"].map((k) => (
              <Input key={k} label={`${titleCase(k)} / month`} type="number" step="0.01" min="0" value={form[k] ?? ""} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
            ))}
            <Input label="TDS / month" type="number" step="0.01" min="0" value={form.tds_monthly ?? 0} onChange={(e) => setForm({ ...form, tds_monthly: e.target.value })} />
            <div className="flex flex-wrap items-end gap-4 md:col-span-2">
              <Checkbox label="PF" checked={form.pf_applicable} onChange={(v) => setForm({ ...form, pf_applicable: v })} />
              <Checkbox label="ESIC (if gross ≤ ₹21,000)" checked={form.esi_applicable} onChange={(v) => setForm({ ...form, esi_applicable: v })} />
              <Checkbox label="Professional tax" checked={form.pt_applicable} onChange={(v) => setForm({ ...form, pt_applicable: v })} />
            </div>
            <p className="text-xs text-subtle md:col-span-3">Indian statutory deductions only apply to India-region staff. Nepal staff are paid in NPR without PF/ESIC.</p>
            <div className="flex justify-end gap-2 md:col-span-3"><Button type="button" variant="ghost" onClick={() => setForm(null)}>Cancel</Button><Button type="submit" loading={save.isPending}>Save</Button></div>
          </form>
        )}
      </Modal>
      {requesting && <RequestCompensationModal employeeId={id} onClose={() => setRequesting(false)} />}
    </div>
  );
}

function LeaveTab({ id }: { id: string }) {
  const { isHr } = useAuth();
  const [year, setYear] = useState(new Date().getFullYear());
  const key = ["employee", id, "balances", year];
  const q = useQuery({ queryKey: key, queryFn: async () => unwrap(await supabase.from("leave_balances").select("*, leave_types(code, name, sort_order)").eq("employee_id", id).eq("year", year)) as any[] });
  const adj = useAction(async ({ rid, v }: { rid: string; v: number }) => unwrap(await supabase.from("leave_balances").update({ adjustment: v }).eq("id", rid)), { success: "Adjustment saved", invalidate: [key] });
  const rows = (q.data ?? []).sort((a, b) => a.leave_types.sort_order - b.leave_types.sort_order);
  return (
    <div>
      <div className="mb-3 max-w-[160px]"><Input label="Year" type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} /></div>
      <DataTable rows={rows} loading={q.isLoading} rowKey={(r) => r.id} empty={<Empty title="No balances for this year" hint="Allocate balances from Settings → Leave types." />} columns={[
        { key: "t", header: "Leave", cell: (r) => <b>{r.leave_types.name} ({r.leave_types.code})</b> },
        { key: "a", header: "Allocated", cell: (r) => Number(r.allocated) },
        { key: "c", header: "Carried fwd", cell: (r) => Number(r.carried_forward) },
        { key: "j", header: "Adjustment", cell: (r) => isHr ? <input aria-label="Adjustment" type="number" step="0.5" defaultValue={Number(r.adjustment)} className="field w-24" onBlur={(e) => Number(e.target.value) !== Number(r.adjustment) && adj.mutate({ rid: r.id, v: Number(e.target.value) })} /> : Number(r.adjustment) },
        { key: "u", header: "Used", cell: (r) => Number(r.used) },
        { key: "v", header: "Available", cell: (r) => <b className="text-primary">{Number(r.available)}</b> },
      ]} />
    </div>
  );
}

const ALL_ROLES: Role[] = ["super_admin", "hr", "manager", "accounts", "employee"];
function RolesTab({ userId }: { userId: string | null }) {
  const { is } = useAuth();
  const key = ["roles", userId];
  const q = useQuery({ queryKey: key, enabled: !!userId, queryFn: async () => (unwrap(await supabase.from("user_roles").select("role").eq("user_id", userId!)) as { role: Role }[]).map((r) => r.role) });
  const toggle = useAction(async ({ role, on }: { role: Role; on: boolean }) => {
    unwrap(on ? await supabase.from("user_roles").insert({ user_id: userId, role }) : await supabase.from("user_roles").delete().eq("user_id", userId!).eq("role", role));
  }, { success: "Roles updated", invalidate: [key] });
  if (!userId) return <Card><Empty title="No login yet" hint="Send an invite first; roles attach to the login." /></Card>;
  if (q.isLoading) return <Spinner />;
  const superAdmin = is("super_admin");
  return (
    <Card title="Access roles">
      <div className="space-y-1">
        {ALL_ROLES.map((r) => {
          const locked = !superAdmin && (r === "super_admin" || r === "hr");
          return (
            <div key={r} className="flex items-center justify-between">
              <Checkbox label={`${titleCase(r)}${r === "super_admin" ? " (Director)" : ""}`} checked={!!q.data?.includes(r)} onChange={(on) => !locked && toggle.mutate({ role: r, on })} />
              {locked && <span className="text-xs text-subtle">Only a super admin can change this</span>}
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-subtle">Manager access to a team comes from the "Reporting manager" field; the Manager role unlocks the approvals screen.</p>
    </Card>
  );
}

function LettersTab({ id }: { id: string }) {
  const [view, setView] = useState<any>(null);
  const [issue, setIssue] = useState(false);
  const q = useQuery({ queryKey: ["letters", id], queryFn: async () => unwrap(await supabase.from("issued_letters").select("*").eq("employee_id", id).order("letter_date", { ascending: false })) as any[] });
  return (
    <div>
      <div className="mb-3 flex justify-end"><Button onClick={() => setIssue(true)}><Plus className="h-4 w-4" /> Issue letter</Button></div>
      <DataTable rows={q.data} loading={q.isLoading} rowKey={(r) => r.id} onRowClick={setView} empty={<Empty title="No letters issued" />} columns={[
        { key: "t", header: "Letter", cell: (r) => <b>{titleCase(r.template_code)}</b> },
        { key: "d", header: "Date", cell: (r) => fmtDate(r.letter_date) },
        { key: "c", header: "Issued", cell: (r) => fmtDate(r.created_at) },
      ]} />
      <Modal open={!!view} onClose={() => setView(null)} title={view ? titleCase(view.template_code) : ""} wide>
        {view && <><pre className="max-h-[60vh] overflow-y-auto whitespace-pre-wrap font-sans text-sm">{view.content}</pre><div className="mt-4 flex justify-end"><Button variant="secondary" onClick={() => printLetter(view.content)}>Print / Save as PDF</Button></div></>}
      </Modal>
      {issue && <IssueLetterModal employeeId={id} onClose={() => setIssue(false)} />}
    </div>
  );
}

export function printLetter(content: string) {
  const w = window.open("", "_blank", "noopener,width=800,height=900");
  if (!w) return;
  const esc = content.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  w.document.write(`<!DOCTYPE html><html><head><title>Letter</title><style>body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:13px;line-height:1.6;max-width:680px;margin:48px auto;white-space:pre-wrap}</style></head><body>${esc}</body></html>`);
  w.document.close();
  w.focus();
  w.print();
}

export default function EmployeeDetail() {
  const { id = "" } = useParams();
  const { isHr, isPayroll, is, me } = useAuth();
  const director = is("super_admin");
  const [tab, setTab] = useState<Tab>("overview");
  const [editing, setEditing] = useState(false);
  const [exit, setExit] = useState(false);
  const regions = useRegions();
  const depts = useDepartments();
  const emps = useEmployees(true);
  const q = useQuery({ queryKey: ["employee", id], queryFn: async () => unwrap(await supabase.from("employees").select("*, designations(title)").eq("id", id).single()) as any });
  const probation = useQuery({ queryKey: ["employee", id, "probation"], queryFn: () => rpc<boolean>("is_on_probation", { _employee_id: id }) });
  const confirmEmp = useAction(() => rpc("confirm_employee", { _employee_id: id }), { success: "Employee confirmed: Earned Leave is now available", invalidate: [["employee", id], ["employees"]] });
  const invite = useAction(() => inviteEmployees([id]), { success: (m) => m, invalidate: [["employee", id]] });
  const setActive = useAction((active: boolean) => rpc("set_login_active", { _employee_id: id, _active: active }),
    { success: "Login access updated", invalidate: [["employee", id], ["employees"]] });

  if (q.isLoading) return <Spinner />;
  const e = q.data;
  if (!e) return <Empty title="Employee not found" />;
  const region = regions.data?.find((r) => r.id === e.region_id);

  const tabs: { id: Tab; label: string }[] = [
    { id: "overview", label: "Overview" },
    ...(isPayroll ? [{ id: "personal" as Tab, label: "Personal & bank" }, { id: "salary" as Tab, label: "Salary" }] : []),
    { id: "leave", label: "Leave balance" },
    ...(isHr ? [{ id: "roles" as Tab, label: "Access" }, { id: "documents" as Tab, label: "Documents" }, { id: "checklists" as Tab, label: "Checklists" }, { id: "letters" as Tab, label: "Letters" }, { id: "disciplinary" as Tab, label: "Disciplinary" }] : []),
  ];

  return (
    <div>
      <Link to="/employees" className="mb-3 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary hover:underline"><ArrowLeft className="h-4 w-4" /> Employees</Link>
      <PageHeader title={e.full_name} subtitle={<span className="flex flex-wrap items-center gap-2">{e.emp_code} · {e.designations?.title ?? "No designation"} · {region?.name} <Badge value={e.status} />{probation.data && <Badge value="pending" label="On probation" />}{e.login_disabled && <Badge value="rejected" label="Login deactivated" />}</span>}
        actions={(isHr || director) && <>
          {director && e.user_id && e.id !== me?.id && (e.login_disabled
            ? <Button variant="secondary" loading={setActive.isPending} onClick={() => confirm(`Reactivate ${e.full_name}'s login?`) && setActive.mutate(true)}>Reactivate login</Button>
            : <Button variant="ghost" loading={setActive.isPending} onClick={() => confirm(`Deactivate ${e.full_name}'s login? They are signed out of everything at once and cannot sign in until reactivated.`) && setActive.mutate(false)}>Deactivate login</Button>)}
          {!e.user_id && <Button variant="secondary" loading={invite.isPending} onClick={() => invite.mutate(undefined)}><Mail className="h-4 w-4" /> Send login invite</Button>}
          {probation.data && <Button variant="secondary" loading={confirmEmp.isPending} onClick={() => confirm(`Confirm ${e.full_name} today?`) && confirmEmp.mutate(undefined)}>Confirm employee</Button>}
          {e.status === "active" && <Button variant="ghost" onClick={() => setExit(true)}>Initiate exit</Button>}
          <Button onClick={() => setEditing(true)}>Edit</Button>
        </>} />
      <Tabs value={tab} onChange={setTab} tabs={tabs} />

      {tab === "overview" && (
        <div className="grid gap-5 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <div className="mb-4 flex items-center gap-3"><Avatar name={e.full_name} url={e.avatar_url} size={56} /><div><div className="font-bold">{e.email}</div><div className="text-sm text-subtle">{e.phone ?? "No phone"}</div></div></div>
            <dl className="grid gap-x-6 gap-y-3 text-sm md:grid-cols-2">
              {[["Department", depts.data?.find((d) => d.id === e.department_id)?.name], ["Reporting manager", empName(emps.data, e.reporting_manager_id)],
                ["Employment type", titleCase(e.employment_type)], ["Work location", e.work_location], ["Gender", titleCase(e.gender)], ["Date of birth", fmtDate(e.date_of_birth)],
                ["Date of joining", fmtDate(e.date_of_joining)], ["Probation ends", fmtDate(e.probation_end_date)], ["Confirmed on", fmtDate(e.confirmation_date)],
                ["Exit date", fmtDate(e.date_of_exit)], ["Region / currency", `${region?.name ?? ""} · ${region?.currency ?? ""}`], ["Login", !e.user_id ? "Not invited" : e.login_disabled ? "Deactivated" : "Active"]].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3 border-b border-line pb-2"><dt className="text-subtle">{k}</dt><dd className="text-right font-medium">{v || "—"}</dd></div>
              ))}
            </dl>
          </Card>
          {isHr ? <ChecklistPanel employeeId={id} kind={e.status === "active" ? "joining" : "exit"} /> : <div />}
        </div>
      )}
      {tab === "personal" && <PersonalTab id={id} />}
      {tab === "salary" && <SalaryTab id={id} currency={region?.currency ?? "INR"} />}
      {tab === "leave" && <LeaveTab id={id} />}
      {tab === "roles" && <RolesTab userId={e.user_id} />}
      {tab === "documents" && <DocumentsPanel employeeId={id} />}
      {tab === "checklists" && <div className="grid gap-5 lg:grid-cols-2"><ChecklistPanel employeeId={id} kind="joining" /><ChecklistPanel employeeId={id} kind="exit" /></div>}
      {tab === "letters" && <LettersTab id={id} />}
      {tab === "disciplinary" && <DisciplinaryList employeeId={id} />}

      <Modal open={editing} onClose={() => setEditing(false)} title="Edit employee" wide>
        {editing && <EmployeeForm initial={e} onCancel={() => setEditing(false)} onSaved={() => setEditing(false)} />}
      </Modal>
      {exit && <InitiateExitModal employeeId={id} onClose={() => setExit(false)} />}
    </div>
  );
}
