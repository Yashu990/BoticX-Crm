import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Plus, X } from "lucide-react";
import { rpc, supabase, unwrap } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useAction, useEmployees, empName } from "../lib/data";
import { fmtDate, fmtDateTime, fmtMoney, MONTHS, todayISO } from "../lib/format";
import { Badge, Button, DataTable, Empty, Input, Modal, PageHeader, Select, Tabs, Textarea } from "../components/ui";

type Kind = "salary_revision" | "bonus" | "incentive";
const KIND_LABEL: Record<Kind, string> = { salary_revision: "Salary revision", bonus: "Bonus", incentive: "Incentive" };

interface Req {
  id: string; employee_id: string; kind: Kind; current_annual_gross: number | null; new_annual_gross: number | null;
  effective_from: string | null; amount: number | null; pay_month: number | null; pay_year: number | null; reason: string;
  status: string; requested_by: string | null; reviewed_by: string | null; reviewed_at: string | null; review_note: string | null; created_at: string;
}

/** Raise a salary revision, bonus or incentive for Director approval. */
export function RequestCompensationModal({ employeeId, initialKind = "salary_revision", onClose }: { employeeId?: string; initialKind?: Kind; onClose: () => void }) {
  const { me, isPayroll } = useAuth();
  const emps = useEmployees();
  const now = new Date();
  const [f, setF] = useState({
    employee_id: employeeId ?? "", kind: initialKind as Kind, reason: "", new_annual_gross: "",
    effective_from: todayISO(), amount: "", pay_month: String(now.getMonth() + 1), pay_year: String(now.getFullYear()),
  });
  // Managers may only recommend for their direct reportees.
  const choices = (emps.data ?? []).filter((e) => e.id !== me?.id && (isPayroll || e.reporting_manager_id === me?.id));
  const go = useAction(() => rpc("request_compensation", {
    _employee_id: f.employee_id, _kind: f.kind, _reason: f.reason,
    _new_annual_gross: f.kind === "salary_revision" ? Number(f.new_annual_gross) : null,
    _effective_from: f.kind === "salary_revision" ? f.effective_from : null,
    _amount: f.kind !== "salary_revision" ? Number(f.amount) : null,
    _pay_month: f.kind !== "salary_revision" ? Number(f.pay_month) : null,
    _pay_year: f.kind !== "salary_revision" ? Number(f.pay_year) : null,
  }), { success: "Sent to the Director for approval", invalidate: [["compensation"]], onDone: onClose });

  return (
    <Modal open onClose={onClose} title="Request for Director approval">
      <form className="grid gap-4 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); go.mutate(undefined); }}>
        {!employeeId && <Select label="Employee" required className="md:col-span-2" placeholder="Choose…" value={f.employee_id} onChange={(e) => setF({ ...f, employee_id: e.target.value })} options={choices.map((e) => ({ value: e.id, label: `${e.full_name} (${e.emp_code})` }))} />}
        <Select label="Type" className="md:col-span-2" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as Kind })} options={(Object.keys(KIND_LABEL) as Kind[]).map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
        {f.kind === "salary_revision" ? <>
          <Input label="New annual gross" type="number" min="1" step="1" required value={f.new_annual_gross} onChange={(e) => setF({ ...f, new_annual_gross: e.target.value })} hint="Split automatically: Basic 50% · HRA 40% of Basic · Special = rest" />
          <Input label="Effective from" type="date" required value={f.effective_from} onChange={(e) => setF({ ...f, effective_from: e.target.value })} />
        </> : <>
          <Input label="Amount" type="number" min="1" step="0.01" required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
          <div className="grid grid-cols-2 gap-2">
            <Select label="Pay with" value={f.pay_month} onChange={(e) => setF({ ...f, pay_month: e.target.value })} options={MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))} />
            <Input label="Year" type="number" value={f.pay_year} onChange={(e) => setF({ ...f, pay_year: e.target.value })} />
          </div>
        </>}
        <Textarea label="Reason" required className="md:col-span-2" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder={f.kind === "salary_revision" ? "Annual appraisal: Exceeds Expectations" : "Q4 target achieved"} />
        <div className="flex justify-end gap-2 md:col-span-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={go.isPending}>Send for approval</Button></div>
      </form>
    </Modal>
  );
}

function Decide({ row, approve, onClose }: { row: Req; approve: boolean; onClose: () => void }) {
  const [note, setNote] = useState("");
  const go = useAction(() => rpc("review_compensation", { _id: row.id, _approve: approve, _note: note || null }),
    { success: approve ? (row.kind === "salary_revision" ? "Approved: new salary structure created" : "Approved: added to that month's payroll") : "Rejected", invalidate: [["compensation"], ["payroll"], ["employee"]], onDone: onClose });
  return (
    <Modal open onClose={onClose} title={approve ? "Approve" : "Reject"}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); go.mutate(undefined); }}>
        <Textarea label={approve ? "Note (optional)" : "Reason for rejection"} required={!approve} value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant={approve ? "primary" : "danger"} loading={go.isPending}>{approve ? "Approve" : "Reject"}</Button></div>
      </form>
    </Modal>
  );
}

export default function Compensation() {
  const { is } = useAuth();
  const director = is("super_admin");
  const [status, setStatus] = useState<"pending" | "all">("pending");
  const [creating, setCreating] = useState(false);
  const [decide, setDecide] = useState<{ row: Req; approve: boolean } | null>(null);
  const emps = useEmployees(true);
  const q = useQuery({
    queryKey: ["compensation", status],
    queryFn: async () => {
      let qb = supabase.from("compensation_requests").select("*").order("created_at", { ascending: false }).limit(300);
      if (status === "pending") qb = qb.eq("status", "pending");
      return unwrap(await qb) as Req[];
    },
  });

  const change = (r: Req) => {
    if (r.kind !== "salary_revision") return <div><b>{fmtMoney(r.amount)}</b><div className="text-xs text-subtle">with {MONTHS[(r.pay_month ?? 1) - 1]} {r.pay_year} payroll</div></div>;
    const cur = Number(r.current_annual_gross ?? 0), nu = Number(r.new_annual_gross ?? 0);
    const pct = cur ? ((nu - cur) / cur) * 100 : null;
    return <div><span className="text-subtle">{fmtMoney(cur)} →</span> <b>{fmtMoney(nu)}</b> / yr{pct != null && <span className={`ml-1 text-xs font-semibold ${pct >= 0 ? "text-primary" : "text-red-600"}`}>{pct >= 0 ? "+" : ""}{pct.toFixed(1)}%</span>}<div className="text-xs text-subtle">from {fmtDate(r.effective_from)}</div></div>;
  };

  return (
    <div>
      <PageHeader title="Salary & bonus" subtitle={director ? "Salary revisions, bonuses and incentives waiting for your approval" : "Recommend salary revisions, bonuses and incentives: the Director approves them"}
        actions={<Button onClick={() => setCreating(true)}><Plus className="h-4 w-4" /> New request</Button>} />
      <Tabs value={status} onChange={setStatus} tabs={[{ id: "pending", label: "Pending" }, { id: "all", label: "All" }]} />
      <DataTable rows={q.data} loading={q.isLoading} rowKey={(r) => r.id} empty={<Empty title={status === "pending" ? "Nothing waiting" : "No requests yet"} />} columns={[
        { key: "e", header: "Employee", cell: (r) => <b>{empName(emps.data, r.employee_id)}</b> },
        { key: "k", header: "Type", cell: (r) => KIND_LABEL[r.kind] },
        { key: "c", header: "Change", cell: change },
        { key: "r", header: "Reason", cell: (r) => <div className="max-w-xs">{r.reason}<div className="text-xs text-subtle">by {empName(emps.data, r.requested_by)} · {fmtDateTime(r.created_at)}</div></div> },
        { key: "s", header: "Status", cell: (r) => <div><Badge value={r.status} />{r.review_note && <div className="mt-1 max-w-48 text-xs text-subtle">{r.review_note}</div>}</div> },
        { key: "a", header: "", className: "text-right", cell: (r) => director && r.status === "pending" ? (
          <div className="flex justify-end gap-1">
            <Button variant="secondary" onClick={() => setDecide({ row: r, approve: true })}><Check className="h-4 w-4" /> Approve</Button>
            <Button variant="ghost" onClick={() => setDecide({ row: r, approve: false })}><X className="h-4 w-4" /> Reject</Button>
          </div>) : null },
      ]} />
      {creating && <RequestCompensationModal onClose={() => setCreating(false)} />}
      {decide && <Decide row={decide.row} approve={decide.approve} onClose={() => setDecide(null)} />}
    </div>
  );
}
