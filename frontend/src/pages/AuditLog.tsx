import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase, unwrap } from "../lib/supabase";
import { fmtDateTime, titleCase } from "../lib/format";
import { Badge, DataTable, Empty, Input, Modal, PageHeader, Select } from "../components/ui";

interface Entry {
  id: number; created_at: string; action: "INSERT" | "UPDATE" | "DELETE"; table_name: string; record_id: string | null;
  actor_name: string | null; actor_code: string | null; subject_name: string | null;
  old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null;
}

const AREAS: Record<string, string> = {
  employees: "Employees", employee_sensitive: "Personal & bank details", user_roles: "Access roles", salary_structures: "Salary",
  compensation_requests: "Salary & bonus requests", payroll_runs: "Payroll", payroll_adjustments: "Payroll adjustments",
  leave_requests: "Leave", leave_balances: "Leave balances", comp_off_credits: "Comp off", attendance_regularizations: "Attendance corrections",
  expense_claims: "Reimbursements", employee_exits: "Exit & FnF", kra_reviews: "KRA", pips: "PIP", policy_documents: "Policies",
  company_settings: "Settings", regions: "Regions", departments: "Departments", designations: "Designations", holidays: "Holidays",
  leave_types: "Leave types", assets: "Assets", insurance_policies: "Insurance", issued_letters: "Letters", announcements: "Announcements",
  employee_documents: "Documents", employee_checklist_items: "Checklists",
};
const NOISE = new Set(["updated_at", "created_at"]);
const ACTION_LABEL = { INSERT: "Created", UPDATE: "Changed", DELETE: "Deleted" } as const;
const BADGE = { INSERT: "approved", UPDATE: "pending", DELETE: "rejected" } as const;

function changes(e: Entry): [string, unknown, unknown][] {
  const keys = new Set([...Object.keys(e.old_data ?? {}), ...Object.keys(e.new_data ?? {})]);
  return [...keys].filter((k) => !NOISE.has(k) && JSON.stringify(e.old_data?.[k]) !== JSON.stringify(e.new_data?.[k]))
    .map((k) => [k, e.old_data?.[k], e.new_data?.[k]]);
}
const show = (v: unknown) => v == null || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v);

export default function AuditLog() {
  const [area, setArea] = useState("");
  const [action, setAction] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [open, setOpen] = useState<Entry | null>(null);
  const q = useQuery({
    queryKey: ["audit", area, action, from, to],
    queryFn: async () => {
      let qb = supabase.from("audit_log_view").select("*").order("id", { ascending: false }).limit(300);
      if (area) qb = qb.eq("table_name", area);
      if (action) qb = qb.eq("action", action);
      if (from) qb = qb.gte("created_at", from);
      if (to) qb = qb.lt("created_at", new Date(new Date(to).getTime() + 86_400_000).toISOString().slice(0, 10));
      return unwrap(await qb) as Entry[];
    },
  });

  return (
    <div>
      <PageHeader title="Audit log" subtitle="Who changed what and when: every approval, edit and deletion (latest 300 matching)" />
      <div className="mb-4 grid gap-3 md:grid-cols-4">
        <Select label="Area" value={area} onChange={(e) => setArea(e.target.value)} options={[{ value: "", label: "All areas" }, ...Object.entries(AREAS).sort((a, b) => a[1].localeCompare(b[1])).map(([value, label]) => ({ value, label }))]} />
        <Select label="Action" value={action} onChange={(e) => setAction(e.target.value)} options={[{ value: "", label: "All actions" }, { value: "INSERT", label: "Created" }, { value: "UPDATE", label: "Changed" }, { value: "DELETE", label: "Deleted" }]} />
        <Input label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Input label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <DataTable rows={q.data} loading={q.isLoading} rowKey={(r) => String(r.id)} onRowClick={setOpen} empty={<Empty title="No activity found" />} columns={[
        { key: "t", header: "When", cell: (r) => <span className="whitespace-nowrap">{fmtDateTime(r.created_at)}</span> },
        { key: "w", header: "Who", cell: (r) => r.actor_name ? <b>{r.actor_name}</b> : <span className="text-subtle">System / SQL</span> },
        { key: "a", header: "Action", cell: (r) => <Badge value={BADGE[r.action]} label={ACTION_LABEL[r.action]} /> },
        { key: "r", header: "Area", cell: (r) => AREAS[r.table_name] ?? titleCase(r.table_name) },
        { key: "s", header: "About", cell: (r) => r.subject_name ?? "—" },
        { key: "c", header: "What changed", cell: (r) => {
          const c = changes(r);
          if (r.action !== "UPDATE") return <span className="text-subtle">{c.length} fields</span>;
          return <span className="text-sm">{c.slice(0, 3).map(([k]) => titleCase(k)).join(", ")}{c.length > 3 && ` +${c.length - 3}`}</span>;
        } },
      ]} />
      <Modal open={!!open} onClose={() => setOpen(null)} title={open ? `${ACTION_LABEL[open.action]} · ${AREAS[open.table_name] ?? titleCase(open.table_name)}` : ""} wide>
        {open && (
          <div className="space-y-3 text-sm">
            <p className="text-subtle">{fmtDateTime(open.created_at)} · by {open.actor_name ?? "System / SQL"}{open.subject_name && ` · about ${open.subject_name}`}</p>
            <div className="table-wrap">
              <table className="tbl">
                <thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead>
                <tbody>
                  {changes(open).map(([k, a, b]) => (
                    <tr key={k}><td className="font-semibold">{titleCase(k)}</td><td className="max-w-64 break-words text-subtle">{show(a)}</td><td className="max-w-64 break-words">{show(b)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
