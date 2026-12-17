import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Mail, Plus, Search, SlidersHorizontal } from "lucide-react";
import { callFunction, supabase, unwrap } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useAction, useDepartments, useDesignations, useEmployees, useRegions } from "../lib/data";
import { fmtDate, titleCase, todayISO } from "../lib/format";
import { Avatar, Badge, Button, DataTable, Input, Select } from "../components/ui";

export const EMPLOYMENT_TYPES = ["full_time", "part_time", "intern", "consultant"];

export function EmployeeForm({ initial, onSaved, onCancel }: { initial?: Record<string, any>; onSaved: (id: string) => void; onCancel: () => void }) {
  const regions = useRegions();
  const depts = useDepartments();
  const desigs = useDesignations();
  const emps = useEmployees();
  const isNew = !initial?.id;
  const [f, setF] = useState<Record<string, any>>(initial ?? {
    first_name: "", last_name: "", email: "", phone: "", gender: "", date_of_birth: "", date_of_joining: todayISO(),
    region_id: regions.data?.find((r) => r.is_default)?.id ?? "", department_id: "", designation_id: "", reporting_manager_id: "",
    employment_type: "full_time", work_location: "", emp_code: "",
  });
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = useAction(async () => {
    const keys = ["first_name", "last_name", "email", "phone", "gender", "date_of_birth", "date_of_joining", "region_id", "department_id", "designation_id", "reporting_manager_id", "employment_type", "work_location", "emp_code", "probation_end_date", "status", "remarks"];
    const payload: Record<string, any> = {};
    for (const k of keys) if (k in f) payload[k] = f[k] === "" ? null : f[k];
    payload.email = String(payload.email ?? "").trim().toLowerCase();
    if (isNew && !payload.emp_code) delete payload.emp_code;
    const res = isNew
      ? await supabase.from("employees").insert(payload).select("id").single()
      : await supabase.from("employees").update(payload).eq("id", initial!.id).select("id").single();
    return (unwrap(res) as { id: string }).id;
  }, { success: isNew ? "Employee added: leave balances and joining checklist created" : "Saved", invalidate: [["employees-lite"], ["employees"], ["employee"]], onDone: onSaved });

  return (
    <form className="grid gap-4 md:grid-cols-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
      <Input label="First name" required value={f.first_name} onChange={set("first_name")} />
      <Input label="Last name" value={f.last_name ?? ""} onChange={set("last_name")} />
      <Input label="Employee code" value={f.emp_code ?? ""} onChange={set("emp_code")} placeholder="Auto (BTX-0xx)" disabled={!isNew} />
      <Input label="Official email (login)" type="email" required value={f.email} onChange={set("email")} />
      <Input label="Mobile" value={f.phone ?? ""} onChange={set("phone")} />
      <Select label="Gender" placeholder="—" value={f.gender ?? ""} onChange={set("gender")} options={["male", "female", "other"].map((g) => ({ value: g, label: titleCase(g) }))} />
      <Input label="Date of birth" type="date" value={f.date_of_birth ?? ""} onChange={set("date_of_birth")} />
      <Input label="Date of joining" type="date" required value={f.date_of_joining} onChange={set("date_of_joining")} />
      <Select label="Employment type" value={f.employment_type} onChange={set("employment_type")} options={EMPLOYMENT_TYPES.map((t) => ({ value: t, label: titleCase(t) }))} />
      <Select label="Region" required placeholder="Choose…" value={f.region_id} onChange={set("region_id")} options={(regions.data ?? []).map((r) => ({ value: r.id, label: `${r.name} (${r.currency})` }))} />
      <Select label="Department" placeholder="—" value={f.department_id ?? ""} onChange={set("department_id")} options={(depts.data ?? []).map((d) => ({ value: d.id, label: d.name }))} />
      <Select label="Designation" placeholder="—" value={f.designation_id ?? ""} onChange={set("designation_id")} options={(desigs.data ?? []).filter((d) => !f.department_id || !d.department_id || d.department_id === f.department_id).map((d) => ({ value: d.id, label: d.title }))} hint="Add designations in Settings" />
      <Select label="Reporting manager" placeholder="—" value={f.reporting_manager_id ?? ""} onChange={set("reporting_manager_id")} options={(emps.data ?? []).filter((e) => e.id !== initial?.id).map((e) => ({ value: e.id, label: e.full_name }))} />
      <Input label="Work location" value={f.work_location ?? ""} onChange={set("work_location")} placeholder="Ghaziabad / Kathmandu / Remote" />
      {!isNew && <Input label="Probation end" type="date" value={f.probation_end_date ?? ""} onChange={set("probation_end_date")} />}
      {!isNew && <Select label="Status" value={f.status} onChange={set("status")} options={["active", "on_notice", "exited", "absconding"].map((s) => ({ value: s, label: titleCase(s) }))} />}
      <div className="flex justify-end gap-2 md:col-span-3"><Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button><Button type="submit" loading={save.isPending}>{isNew ? "Add employee" : "Save"}</Button></div>
    </form>
  );
}

export async function inviteEmployees(ids: string[]) {
  const r = await callFunction<{ results: { email?: string; ok: boolean; error?: string }[] }>("invite-employee", { employee_ids: ids, redirect_to: `${location.origin}/set-password` });
  const ok = r.results.filter((x) => x.ok).length;
  const failed = r.results.filter((x) => !x.ok).map((x) => `${x.email ?? ""}: ${x.error}`);
  return `${ok} invite(s) sent${failed.length ? `. Skipped: ${failed.join("; ")}` : ""}`;
}

const PAGE = 10;

export default function Employees() {
  const { isHr } = useAuth();
  const nav = useNavigate();
  const regions = useRegions();
  const depts = useDepartments();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("current");
  const [region, setRegion] = useState("");
  const [dept, setDept] = useState("");
  const [filters, setFilters] = useState(false);
  const [page, setPage] = useState(1);

  const q = useQuery({
    queryKey: ["employees", "list"],
    queryFn: async () => unwrap(await supabase.from("employees").select("id, emp_code, full_name, email, phone, status, region_id, department_id, date_of_joining, user_id, avatar_url, designations(title)").order("emp_code")) as any[],
  });
  const rows = useMemo(() => {
    const t = search.trim().toLowerCase();
    return (q.data ?? []).filter((e) =>
      (status === "all" || (status === "current" ? ["active", "on_notice"].includes(e.status) : e.status === status)) &&
      (!region || e.region_id === region) && (!dept || e.department_id === dept) &&
      (!t || `${e.full_name} ${e.emp_code} ${e.email} ${e.designations?.title ?? ""}`.toLowerCase().includes(t)));
  }, [q.data, status, region, dept, search]);
  useEffect(() => setPage(1), [search, status, region, dept]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const shown = rows.slice((page - 1) * PAGE, page * PAGE);
  const noLogin = rows.filter((e) => !e.user_id && ["active", "on_notice"].includes(e.status));
  const invite = useAction((ids: string[]) => inviteEmployees(ids), { success: (m) => m, invalidate: [["employees"]] });
  const deptName = (id: string | null) => depts.data?.find((d) => d.id === id)?.name ?? "—";
  const pageList = Array.from({ length: pages }, (_, i) => i + 1).filter((n) => n === 1 || n === pages || Math.abs(n - page) <= 1);

  return (
    <div className="rounded-lg bg-white p-5 shadow-card">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-2xl font-bold text-ink">Employees</h1>
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <input aria-label="Search employees" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name, emp ID, designation…"
            className="h-11 w-full rounded-lg border border-line-strong pl-9 pr-3 text-sm outline-none focus:border-primary" />
        </div>
        <button aria-label="Filters" aria-expanded={filters} onClick={() => setFilters(!filters)} className={`flex h-11 w-11 items-center justify-center rounded-lg border ${filters ? "border-primary text-primary" : "border-line-strong text-muted"}`}><SlidersHorizontal className="h-4 w-4" /></button>
        {isHr && noLogin.length > 0 && <Button variant="secondary" loading={invite.isPending} onClick={() => confirm(`Send login invites to ${noLogin.length} employee(s)?`) && invite.mutate(noLogin.map((e) => e.id))}><Mail className="h-4 w-4" /> Invite {noLogin.length}</Button>}
        {isHr && <Button onClick={() => nav("/employees/new")}><Plus className="h-4 w-4" /> Add Employee</Button>}
      </div>
      {filters && (
        <div className="mb-4 grid gap-3 rounded-lg bg-surface/60 p-3 md:grid-cols-3">
          <Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: "current", label: "Current" }, { value: "active", label: "Active" }, { value: "on_notice", label: "On notice" }, { value: "exited", label: "Exited" }, { value: "all", label: "All" }]} />
          <Select label="Department" value={dept} onChange={(e) => setDept(e.target.value)} options={[{ value: "", label: "All departments" }, ...(depts.data ?? []).map((d) => ({ value: d.id, label: d.name }))]} />
          <Select label="Region" value={region} onChange={(e) => setRegion(e.target.value)} options={[{ value: "", label: "All regions" }, ...(regions.data ?? []).map((r) => ({ value: r.id, label: r.name }))]} />
        </div>
      )}
      <DataTable rows={shown} loading={q.isLoading} rowKey={(r) => r.id} onRowClick={(r) => nav(`/employees/${r.id}`)} columns={[
        { key: "n", header: "#", cell: (r) => (page - 1) * PAGE + shown.indexOf(r) + 1 },
        { key: "e", header: "Employee", cell: (r) => <div className="flex items-center gap-2"><Avatar name={r.full_name} url={r.avatar_url} size={32} /><b>{r.full_name}</b></div> },
        { key: "c", header: "Emp ID", cell: (r) => r.emp_code },
        { key: "d", header: "Department", cell: (r) => deptName(r.department_id) },
        { key: "g", header: "Designation", cell: (r) => r.designations?.title ?? "—" },
        { key: "j", header: "Joining Date", cell: (r) => fmtDate(r.date_of_joining) },
        { key: "s", header: "Status", cell: (r) => <Badge value={r.status} /> },
      ]} />
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
        <span>Showing {rows.length ? (page - 1) * PAGE + 1 : 0}–{Math.min(page * PAGE, rows.length)} of {rows.length}</span>
        <div className="flex items-center gap-1">
          <button aria-label="Previous page" disabled={page === 1} onClick={() => setPage(page - 1)} className="flex h-9 w-9 items-center justify-center rounded-md border border-line-strong disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
          {pageList.map((n, i) => (
            <span key={n} className="flex items-center">
              {i > 0 && n - pageList[i - 1] > 1 && <span className="px-1">…</span>}
              <button aria-current={n === page} onClick={() => setPage(n)} className={`h-9 min-w-9 rounded-md px-2 font-semibold ${n === page ? "bg-primary text-white" : "text-ink hover:bg-surface"}`}>{n}</button>
            </span>
          ))}
          <button aria-label="Next page" disabled={page === pages} onClick={() => setPage(page + 1)} className="flex h-9 w-9 items-center justify-center rounded-md border border-line-strong disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
        </div>
      </div>
    </div>
  );
}
