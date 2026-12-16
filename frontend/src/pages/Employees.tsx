import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Download, Mail, Plus, Search } from "lucide-react";
import { callFunction, supabase, unwrap } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useAction, useDepartments, useDesignations, useEmployees, useRegions } from "../lib/data";
import { fmtDate, titleCase, todayISO } from "../lib/format";
import { Avatar, Badge, Button, DataTable, Input, Modal, PageHeader, Select } from "../components/ui";
import { downloadCsv } from "./Reports";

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

function exportEmployees(rows: any[], depts?: { id: string; name: string }[], regions?: { id: string; code: string }[], all?: { id: string; full_name: string; reporting_manager_id: string | null }[]) {
  const name = (list: { id: string; name: string }[] | undefined, id: string | null) => list?.find((x) => x.id === id)?.name ?? "";
  const mgr = (id: string) => { const m = all?.find((x) => x.id === id)?.reporting_manager_id; return all?.find((x) => x.id === m)?.full_name ?? ""; };
  downloadCsv(`employees-${todayISO()}.csv`,
    ["Emp code", "Name", "Email", "Phone", "Department", "Designation", "Region", "Reporting manager", "Employment type", "Status", "Date of joining", "Confirmed on"],
    rows.map((e) => [e.emp_code, e.full_name, e.email, e.phone, name(depts, e.department_id), e.designations?.title, regions?.find((r) => r.id === e.region_id)?.code,
      mgr(e.id), titleCase(e.employment_type), titleCase(e.status), e.date_of_joining, e.confirmation_date]));
}

export default function Employees() {
  const { isHr } = useAuth();
  const nav = useNavigate();
  const regions = useRegions();
  const depts = useDepartments();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("current");
  const [region, setRegion] = useState("");
  const [adding, setAdding] = useState(false);

  const q = useQuery({
    queryKey: ["employees", "list"],
    queryFn: async () => unwrap(await supabase.from("employees").select("id, emp_code, full_name, email, phone, status, region_id, department_id, date_of_joining, confirmation_date, employment_type, user_id, avatar_url, designations(title)").order("emp_code")) as any[],
  });
  const rows = useMemo(() => (q.data ?? []).filter((e) =>
    (status === "all" || (status === "current" ? ["active", "on_notice"].includes(e.status) : e.status === status)) &&
    (!region || e.region_id === region) &&
    (!search || `${e.full_name} ${e.emp_code} ${e.email}`.toLowerCase().includes(search.toLowerCase()))), [q.data, status, region, search]);
  const noLogin = rows.filter((e) => !e.user_id && ["active", "on_notice"].includes(e.status));
  const invite = useAction((ids: string[]) => inviteEmployees(ids), { success: (m) => m, invalidate: [["employees"]] });
  const all = useEmployees();

  return (
    <div>
      <PageHeader title="Employees" subtitle={`${(q.data ?? []).filter((e) => ["active", "on_notice"].includes(e.status)).length} current employees`}
        actions={<>
          <Button variant="secondary" disabled={!rows.length} onClick={() => exportEmployees(rows, depts.data, regions.data, all.data)}><Download className="h-4 w-4" /> Export CSV</Button>
          {isHr && <>
          {noLogin.length > 0 && <Button variant="secondary" loading={invite.isPending} onClick={() => confirm(`Send login invites to ${noLogin.length} employee(s)?`) && invite.mutate(noLogin.map((e) => e.id))}><Mail className="h-4 w-4" /> Invite {noLogin.length} without login</Button>}
          <Button onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add employee</Button>
        </>}</>} />
      <div className="mb-4 grid gap-3 md:grid-cols-4">
        <div className="relative md:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-[38px] h-4 w-4 text-subtle" />
          <Input label="Search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, code or email" className="[&_input]:pl-9" />
        </div>
        <Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: "current", label: "Current" }, { value: "all", label: "All" }, { value: "on_notice", label: "On notice" }, { value: "exited", label: "Exited" }]} />
        <Select label="Region" placeholder="All regions" value={region} onChange={(e) => setRegion(e.target.value)} options={(regions.data ?? []).map((r) => ({ value: r.id, label: r.name }))} />
      </div>
      <DataTable rows={rows} loading={q.isLoading} rowKey={(r) => r.id} onRowClick={(r) => nav(`/employees/${r.id}`)} columns={[
        { key: "n", header: "Employee", cell: (r) => <div className="flex items-center gap-3"><Avatar name={r.full_name} url={r.avatar_url} /><div><b>{r.full_name}</b><div className="text-xs text-subtle">{r.emp_code} · {r.email}</div></div></div> },
        { key: "d", header: "Role", cell: (r) => <div>{r.designations?.title ?? "—"}<div className="text-xs text-subtle">{depts.data?.find((d) => d.id === r.department_id)?.name}</div></div> },
        { key: "r", header: "Region", cell: (r) => regions.data?.find((x) => x.id === r.region_id)?.code },
        { key: "j", header: "Joined", cell: (r) => fmtDate(r.date_of_joining) },
        { key: "c", header: "Confirmation", cell: (r) => r.confirmation_date ? fmtDate(r.confirmation_date) : ["full_time", "part_time"].includes(r.employment_type) ? <Badge value="pending" label="Probation" /> : titleCase(r.employment_type) },
        { key: "s", header: "Status", cell: (r) => <Badge value={r.status} /> },
        { key: "l", header: "Login", cell: (r) => r.user_id ? <Badge value="active" label="Linked" /> : <Badge value="draft" label="No login" /> },
      ]} />
      <Modal open={adding} onClose={() => setAdding(false)} title="Add employee" wide>
        {adding && !all.isLoading && <EmployeeForm onCancel={() => setAdding(false)} onSaved={(id) => { setAdding(false); nav(`/employees/${id}`); }} />}
      </Modal>
    </div>
  );
}
