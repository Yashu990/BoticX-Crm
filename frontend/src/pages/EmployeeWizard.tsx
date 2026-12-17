import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Camera, Check, ChevronRight, Trash2, Upload } from "lucide-react";
import clsx from "clsx";
import { rpc, supabase, unwrap, uploadFile } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useDepartments, useDesignations, useEmployees, useRegions } from "../lib/data";
import { fmtDate, fmtMoney, titleCase, todayISO } from "../lib/format";
import { Avatar, Button, Checkbox, Input, Select, Spinner, useToast } from "../components/ui";
import { DOC_TYPES, DocumentsPanel } from "../components/EmployeePanels";
import { EMPLOYMENT_TYPES, inviteEmployees } from "./Employees";

const STEPS = ["Basic Information", "Employment Details", "Salary & Compensation", "Documents", "Review & Save"];

interface Form {
  full_name: string; emp_code: string; email: string; phone: string; date_of_birth: string; gender: string;
  date_of_joining: string; employment_type: string; region_id: string; department_id: string; designation_id: string;
  reporting_manager_id: string; work_location: string; probation_end_date: string; status: string;
  annual_gross: string; pf_applicable: boolean; esi_applicable: boolean; pt_applicable: boolean; tds_monthly: string;
  invite: boolean;
}

export default function EmployeeWizard() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const editing = !!id;
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { isPayroll } = useAuth();
  const regions = useRegions();
  const depts = useDepartments();
  const desigs = useDesignations();
  const emps = useEmployees();
  const [step, setStep] = useState(0);
  const [photo, setPhoto] = useState<File | null>(null);
  const [docs, setDocs] = useState<{ type: string; file: File }[]>([]);
  const [docType, setDocType] = useState("pan");
  const [saving, setSaving] = useState(false);
  const [f, setF] = useState<Form>({
    full_name: sp.get("name") ?? "", emp_code: "", email: sp.get("email") ?? "", phone: sp.get("phone") ?? "", date_of_birth: "", gender: "", date_of_joining: todayISO(), employment_type: "full_time",
    region_id: "", department_id: "", designation_id: "", reporting_manager_id: "", work_location: "", probation_end_date: "", status: "active",
    annual_gross: "", pf_applicable: true, esi_applicable: true, pt_applicable: true, tds_monthly: "", invite: true,
  });

  const existing = useQuery({ queryKey: ["employee", id], enabled: editing, queryFn: async () => unwrap(await supabase.from("employees").select("*").eq("id", id!).single()) as any });
  const salary = useQuery({ queryKey: ["employee", id, "salary"], enabled: editing, queryFn: async () => unwrap(await supabase.from("salary_structures").select("*").eq("employee_id", id!).order("effective_from", { ascending: false })) as any[] });
  const nextCode = useQuery({ queryKey: ["next_emp_code"], enabled: !editing, queryFn: () => rpc<string>("next_emp_code") });

  useEffect(() => {
    const e = existing.data;
    if (e) setF((x) => ({ ...x, full_name: e.full_name ?? "", emp_code: e.emp_code ?? "", email: e.email ?? "", phone: e.phone ?? "", date_of_birth: e.date_of_birth ?? "", gender: e.gender ?? "",
      date_of_joining: e.date_of_joining ?? "", employment_type: e.employment_type, region_id: e.region_id ?? "", department_id: e.department_id ?? "", designation_id: e.designation_id ?? "",
      reporting_manager_id: e.reporting_manager_id ?? "", work_location: e.work_location ?? "", probation_end_date: e.probation_end_date ?? "", status: e.status, invite: false }));
  }, [existing.data]);
  useEffect(() => { if (!editing && nextCode.data) setF((x) => (x.emp_code ? x : { ...x, emp_code: nextCode.data! })); }, [nextCode.data, editing]);
  useEffect(() => { if (!editing && !f.region_id && regions.data) setF((x) => ({ ...x, region_id: regions.data!.find((r) => r.is_default)?.id ?? "" })); }, [regions.data, editing, f.region_id]);

  if (editing && existing.isLoading) return <Spinner />;
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const hasSalary = (salary.data?.length ?? 0) > 0;
  const currency = regions.data?.find((r) => r.id === f.region_id)?.currency ?? "INR";
  const photoUrl = photo ? URL.createObjectURL(photo) : existing.data?.avatar_url;

  const stepValid = [
    () => f.full_name.trim().split(/\s+/).length >= 1 && f.full_name.trim() !== "" && f.emp_code.trim() !== "" && /\S+@\S+\.\S+/.test(f.email) && f.phone.trim() !== "",
    () => !!f.date_of_joining && !!f.region_id,
    () => true, () => true, () => true,
  ];
  const next = (e: React.FormEvent) => { e.preventDefault(); if (step < 4) setStep(step + 1); else void save(); };

  async function save() {
    setSaving(true);
    try {
      const parts = f.full_name.trim().split(/\s+/);
      const payload: Record<string, unknown> = {
        first_name: parts[0], last_name: parts.slice(1).join(" ") || null, email: f.email.trim().toLowerCase(), phone: f.phone || null,
        date_of_birth: f.date_of_birth || null, gender: f.gender || null, date_of_joining: f.date_of_joining, employment_type: f.employment_type,
        region_id: f.region_id, department_id: f.department_id || null, designation_id: f.designation_id || null,
        reporting_manager_id: f.reporting_manager_id || null, work_location: f.work_location || null,
      };
      if (editing) { payload.probation_end_date = f.probation_end_date || null; payload.status = f.status; }
      else payload.emp_code = f.emp_code.trim();
      const empId = (unwrap(editing
        ? await supabase.from("employees").update(payload).eq("id", id!).select("id").single()
        : await supabase.from("employees").insert(payload).select("id").single()) as { id: string }).id;

      if (photo) {
        const path = `${empId}/avatar-${Date.now()}.${photo.name.split(".").pop() ?? "png"}`;
        const up = await supabase.storage.from("avatars").upload(path, photo, { upsert: true });
        if (up.error) throw up.error;
        const url = supabase.storage.from("avatars").getPublicUrl(path).data.publicUrl;
        unwrap(await supabase.from("employees").update({ avatar_url: url }).eq("id", empId));
      }
      if (!editing && f.annual_gross && isPayroll) {
        unwrap(await supabase.from("salary_structures").insert({
          employee_id: empId, effective_from: f.date_of_joining, auto_split: true, annual_gross: Number(f.annual_gross),
          pf_applicable: f.pf_applicable, esi_applicable: f.esi_applicable, pt_applicable: f.pt_applicable, tds_monthly: Number(f.tds_monthly || 0),
        }));
      }
      for (const d of docs) {
        const path = await uploadFile("employee-documents", empId, d.file);
        unwrap(await supabase.from("employee_documents").insert({ employee_id: empId, doc_type: d.type, file_path: path, verified: true }));
      }
      let msg = editing ? "Employee saved" : "Employee added: leave balances and joining checklist created";
      if (!editing && f.invite) {
        try { msg += `. ${await inviteEmployees([empId])}`; } catch (err) { msg += `. Invite not sent: ${(err as Error).message}`; }
      }
      ["employees", "employees-lite", "employee", "hr_actions", "overview_dashboard", "onboarding", "next_emp_code"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast.ok(msg);
      nav(sp.get("from") === "onboarding" && !editing ? "/onboarding" : `/employees/${empId}`);
    } catch (err) {
      toast.err(err);
    } finally {
      setSaving(false);
    }
  }

  const review: [string, string][] = [
    ["Full name", f.full_name], ["Employee ID", f.emp_code], ["Email", f.email], ["Mobile", f.phone], ["Date of birth", fmtDate(f.date_of_birth)], ["Gender", titleCase(f.gender) || "—"],
    ["Date of joining", fmtDate(f.date_of_joining)], ["Employment type", titleCase(f.employment_type)], ["Region", regions.data?.find((r) => r.id === f.region_id)?.name ?? "—"],
    ["Department", depts.data?.find((d) => d.id === f.department_id)?.name ?? "—"], ["Designation", desigs.data?.find((d) => d.id === f.designation_id)?.title ?? "—"],
    ["Reporting manager", emps.data?.find((e) => e.id === f.reporting_manager_id)?.full_name ?? "—"],
    ...(!editing ? [["Annual gross (CTC)", f.annual_gross ? fmtMoney(f.annual_gross, currency) : "Add later"] as [string, string], ["Documents", docs.length ? `${docs.length} file(s)` : "None"] as [string, string]] : []),
  ];

  return (
    <div>
      <nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1 text-sm text-muted">
        <Link to="/employees" className="hover:text-primary">Employees</Link><ChevronRight className="h-4 w-4" aria-hidden /><span className="font-semibold text-ink">{editing ? "Edit Employee" : "Add Employee"}</span>
      </nav>
      <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
        <ol className="space-y-1 rounded-lg bg-white p-3 shadow-card" aria-label="Steps">
          {STEPS.map((s, i) => (
            <li key={s}>
              <button type="button" onClick={() => (i <= step || stepValid.slice(0, i).every((v) => v())) && setStep(i)}
                className={clsx("flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left text-sm font-medium", i === step ? "bg-surface text-primary" : "text-ink hover:bg-surface/60")}>
                <span className={clsx("flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold", i < step ? "bg-primary text-white" : i === step ? "bg-primary text-white" : "bg-surface text-muted")}>
                  {i < step ? <Check className="h-4 w-4" aria-hidden /> : i + 1}
                </span>
                <span className="flex-1">{s}</span>
                {i === step && <ChevronRight className="h-4 w-4" aria-hidden />}
              </button>
            </li>
          ))}
        </ol>

        <form onSubmit={next} className="rounded-lg bg-white p-6 shadow-card">
          <h2 className="mb-5 text-lg font-bold text-ink">{STEPS[step]}</h2>

          {step === 0 && (
            <div className="flex flex-col gap-6 md:flex-row">
              <label className="flex w-32 shrink-0 cursor-pointer flex-col items-center gap-2 text-sm font-semibold text-primary">
                {photoUrl ? <img src={photoUrl} alt="" className="h-24 w-24 rounded-full object-cover" /> : <span className="flex h-24 w-24 items-center justify-center rounded-full bg-surface"><Camera className="h-7 w-7 text-primary" aria-hidden /></span>}
                Upload Photo
                <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
              </label>
              <div className="grid flex-1 gap-4 md:grid-cols-2">
                <Input label="Full Name *" required value={f.full_name} onChange={set("full_name")} placeholder="e.g. Rohan Kumar" />
                <Input label="Employee ID *" required value={f.emp_code} onChange={set("emp_code")} disabled={editing} />
                <Input label="Email *" type="email" required value={f.email} onChange={set("email")} placeholder="name@company.com" hint="Used to sign in" />
                <Input label="Mobile Number *" required value={f.phone} onChange={set("phone")} placeholder="+91 98765 43210" />
                <Input label="Date of Birth" type="date" value={f.date_of_birth} onChange={set("date_of_birth")} />
                <Select label="Gender" placeholder="Select" value={f.gender} onChange={set("gender")} options={["male", "female", "other"].map((g) => ({ value: g, label: titleCase(g) }))} />
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="grid gap-4 md:grid-cols-2">
              <Input label="Date of Joining *" type="date" required value={f.date_of_joining} onChange={set("date_of_joining")} />
              <Select label="Employment Type" value={f.employment_type} onChange={set("employment_type")} options={EMPLOYMENT_TYPES.map((t) => ({ value: t, label: titleCase(t) }))} />
              <Select label="Region *" required placeholder="Select" value={f.region_id} onChange={set("region_id")} options={(regions.data ?? []).map((r) => ({ value: r.id, label: `${r.name} (${r.currency})` }))} />
              <Select label="Department" placeholder="Select" value={f.department_id} onChange={set("department_id")} options={(depts.data ?? []).map((d) => ({ value: d.id, label: d.name }))} />
              <Select label="Designation" placeholder="Select" value={f.designation_id} onChange={set("designation_id")} options={(desigs.data ?? []).filter((d) => !f.department_id || !d.department_id || d.department_id === f.department_id).map((d) => ({ value: d.id, label: d.title }))} />
              <Select label="Reporting Manager" placeholder="Select" value={f.reporting_manager_id} onChange={set("reporting_manager_id")} options={(emps.data ?? []).filter((e) => e.id !== id).map((e) => ({ value: e.id, label: e.full_name }))} />
              <Input label="Work Location" value={f.work_location} onChange={set("work_location")} placeholder="Ghaziabad / Kathmandu / Remote" />
              {editing && <Input label="Probation End" type="date" value={f.probation_end_date} onChange={set("probation_end_date")} />}
              {editing && <Select label="Status" value={f.status} onChange={set("status")} options={["active", "on_notice", "exited", "absconding"].map((s) => ({ value: s, label: titleCase(s) }))} />}
            </div>
          )}

          {step === 2 && (editing ? (
            <div className="space-y-3 text-sm">
              {hasSalary ? (
                <dl className="grid gap-2 sm:grid-cols-2">
                  {salary.data!.slice(0, 3).map((s) => <div key={s.id} className="rounded-md bg-surface p-3"><dt className="text-muted">From {fmtDate(s.effective_from)}</dt><dd className="text-lg font-bold">{fmtMoney(s.annual_gross ?? s.gross_monthly * 12, currency)} / year</dd></div>)}
                </dl>
              ) : <p className="text-muted">No salary set up yet.</p>}
              <p className="text-muted">Salary changes go through the Director: open the employee's <Link to={`/employees/${id}`} className="font-semibold text-primary hover:underline">Salary tab</Link> to {hasSalary ? "request a revision" : "add the first salary"}.</p>
            </div>
          ) : !isPayroll ? <p className="text-sm text-muted">Accounts or the Director will add the salary.</p> : (
            <div className="grid gap-4 md:grid-cols-2">
              <Input label={`Annual Gross / CTC (${currency})`} type="number" min="0" step="1" value={f.annual_gross} onChange={set("annual_gross")} hint="Leave blank to add later. Split: Basic 50%, HRA 40% of Basic." />
              <Input label="TDS per month" type="number" min="0" step="1" value={f.tds_monthly} onChange={set("tds_monthly")} />
              <div className="flex flex-wrap gap-5 md:col-span-2">
                <Checkbox label="PF applicable" checked={f.pf_applicable} onChange={(v) => setF({ ...f, pf_applicable: v })} />
                <Checkbox label="ESIC applicable" checked={f.esi_applicable} onChange={(v) => setF({ ...f, esi_applicable: v })} />
                <Checkbox label="Professional tax" checked={f.pt_applicable} onChange={(v) => setF({ ...f, pt_applicable: v })} />
              </div>
              <p className="text-xs text-muted md:col-span-2">Effective from the joining date. Later changes need the Director's approval.</p>
            </div>
          ))}

          {step === 3 && (editing ? <DocumentsPanel employeeId={id!} /> : (
            <div className="space-y-4">
              <div className="grid gap-3 md:grid-cols-[220px_1fr]">
                <Select label="Document type" value={docType} onChange={(e) => setDocType(e.target.value)} options={DOC_TYPES.map((d) => ({ value: d, label: titleCase(d) }))} />
                <div><label className="label" htmlFor="wiz-doc">File (PDF / image, 10 MB)</label>
                  <input id="wiz-doc" type="file" accept=".pdf,image/*" className="field" onChange={(e) => { const file = e.target.files?.[0]; if (file) setDocs([...docs, { type: docType, file }]); e.target.value = ""; }} /></div>
              </div>
              {docs.length ? (
                <ul className="divide-y divide-line rounded-md border border-line">
                  {docs.map((d, i) => (
                    <li key={i} className="flex items-center gap-3 px-3 py-2 text-sm"><Upload className="h-4 w-4 text-primary" aria-hidden /><b>{titleCase(d.type)}</b><span className="flex-1 truncate text-muted">{d.file.name}</span>
                      <button type="button" aria-label="Remove" className="flex h-11 w-11 items-center justify-center text-red-600" onClick={() => setDocs(docs.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button></li>
                  ))}
                </ul>
              ) : <p className="text-sm text-muted">No documents added. You can upload them later too. For Aadhaar upload a masked copy.</p>}
            </div>
          ))}

          {step === 4 && (
            <div className="space-y-4">
              <div className="flex items-center gap-4"><Avatar name={f.full_name} url={photoUrl} size={56} /><div><div className="text-lg font-bold text-ink">{f.full_name}</div><div className="text-sm text-muted">{f.emp_code}</div></div></div>
              <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                {review.map(([k, v]) => <div key={k} className="flex justify-between gap-3 border-b border-line py-1.5"><dt className="text-muted">{k}</dt><dd className="text-right font-medium text-ink">{v || "—"}</dd></div>)}
              </dl>
              {!editing && <Checkbox label="Send a login invite by email" checked={f.invite} onChange={(v) => setF({ ...f, invite: v })} />}
            </div>
          )}

          <div className="mt-6 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => (step ? setStep(step - 1) : nav(-1))}>{step ? <><ArrowLeft className="h-4 w-4" /> Back</> : "Cancel"}</Button>
            {step < 4
              ? <Button type="submit" disabled={!stepValid[step]()}>Next <ArrowRight className="h-4 w-4" /></Button>
              : <Button type="submit" loading={saving}><Check className="h-4 w-4" /> {editing ? "Save changes" : "Save employee"}</Button>}
          </div>
        </form>
      </div>
    </div>
  );
}
