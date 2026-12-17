import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { rpc, supabase, unwrap } from "../lib/supabase";
import { useAction, useEmployees, useTabParam, empName } from "../lib/data";
import { fmtDate, fmtMoney, titleCase, todayISO } from "../lib/format";
import { Badge, Button, Card, Checkbox, DataTable, Empty, Input, Modal, Panel, Select, Tabs, Textarea } from "../components/ui";
import { ChecklistPanel } from "../components/EmployeePanels";

const SEPARATION = ["resignation", "termination", "end_of_contract", "absconding"];

export function InitiateExitModal({ employeeId, onClose }: { employeeId?: string; onClose: () => void }) {
  const emps = useEmployees();
  const [f, setF] = useState({ emp: employeeId ?? "", type: "resignation", date: todayISO(), lwd: "", reason: "" });
  const save = useAction(() => rpc("initiate_exit", { _employee_id: f.emp, _separation_type: f.type, _resignation_date: f.date, _last_working_day: f.lwd || null, _reason: f.reason || null }),
    { success: "Exit initiated: exit checklist created", invalidate: [["exits"], ["employee"], ["employees"]], onDone: onClose });
  return (
    <Modal open onClose={onClose} title="Initiate exit">
      <form className="grid gap-4 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        {!employeeId && <Select className="md:col-span-2" label="Employee" required placeholder="Choose…" value={f.emp} onChange={(e) => setF({ ...f, emp: e.target.value })} options={(emps.data ?? []).filter((e) => e.status === "active").map((e) => ({ value: e.id, label: `${e.full_name} (${e.emp_code})` }))} />}
        <Select label="Separation type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} options={SEPARATION.map((s) => ({ value: s, label: titleCase(s) }))} />
        <Input label="Resignation / notice date" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        <Input className="md:col-span-2" label="Last working day" type="date" value={f.lwd} onChange={(e) => setF({ ...f, lwd: e.target.value })} hint="Leave blank to use the full notice period: 15 days on probation, 30 days when confirmed." />
        <Textarea className="md:col-span-2" label="Reason" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
        <div className="flex justify-end gap-2 md:col-span-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending}>Initiate</Button></div>
      </form>
    </Modal>
  );
}

function ExitDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const emps = useEmployees(true);
  const key = ["exits", id];
  const q = useQuery({ queryKey: key, queryFn: async () => unwrap(await supabase.from("employee_exits").select("*").eq("id", id).single()) as any });
  const [f, setF] = useState<any>(null);
  useEffect(() => { if (q.data) setF(q.data); }, [q.data]);
  const inv = [["exits"]];
  const save = useAction(async () => unwrap(await supabase.from("employee_exits").update({
    last_working_day: f.last_working_day, shortfall_waived: f.shortfall_waived, resignation_accepted: f.resignation_accepted,
    reason: f.reason, exit_interview_notes: f.exit_interview_notes, other_payables: Number(f.other_payables || 0), other_recoveries: Number(f.other_recoveries || 0),
  }).eq("id", id)), { success: "Saved", invalidate: inv });
  const calc = useAction(() => rpc("calculate_fnf", { _exit_id: id }), { success: "FnF calculated", invalidate: inv });
  const approve = useAction(() => rpc("approve_fnf", { _exit_id: id }), { success: "FnF approved", invalidate: inv });
  const paid = useAction(() => rpc("mark_fnf_paid", { _exit_id: id }), { success: "FnF paid: employee marked exited", invalidate: [...inv, ["employees"]] });

  if (!f) return null;
  const locked = ["approved", "paid"].includes(f.fnf_status);
  const b = f.fnf_breakdown ?? {};
  return (
    <Modal open onClose={onClose} title={`Exit · ${empName(emps.data, f.employee_id)}`} wide>
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 text-sm">
            {[["Type", titleCase(f.separation_type)], ["Resigned on", fmtDate(f.resignation_date)], ["Notice period", `${f.notice_period_days} days`], ["Served", `${f.notice_served_days} days`], ["Shortfall", `${f.notice_shortfall_days} days`], ["FnF due", fmtDate(f.fnf_due_date)]].map(([k, v]) => (
              <div key={k} className="rounded-md bg-surface p-2"><div className="text-xs text-subtle">{k}</div><div className="font-semibold">{v}</div></div>
            ))}
          </div>
          <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
            <Input label="Last working day" type="date" disabled={locked} value={f.last_working_day} onChange={(e) => setF({ ...f, last_working_day: e.target.value })} />
            <div className="flex flex-col justify-end">
              <Checkbox label="Resignation accepted" checked={f.resignation_accepted} onChange={(v) => setF({ ...f, resignation_accepted: v })} />
              <Checkbox label="Waive notice shortfall" checked={f.shortfall_waived} onChange={(v) => setF({ ...f, shortfall_waived: v })} />
            </div>
            <Input label="Other payables" type="number" step="0.01" disabled={locked} value={f.other_payables} onChange={(e) => setF({ ...f, other_payables: e.target.value })} hint="Calculated FnF fills pending claims" />
            <Input label="Other recoveries" type="number" step="0.01" disabled={locked} value={f.other_recoveries} onChange={(e) => setF({ ...f, other_recoveries: e.target.value })} hint="e.g. unreturned assets, advances" />
            <Textarea className="md:col-span-2" label="Exit interview notes" value={f.exit_interview_notes ?? ""} onChange={(e) => setF({ ...f, exit_interview_notes: e.target.value })} />
            <div className="flex justify-end md:col-span-2"><Button type="submit" variant="secondary" loading={save.isPending}>Save</Button></div>
          </form>
        </div>
        <div className="space-y-4">
          <Card title={<span className="flex items-center gap-2">Full & Final <Badge value={f.fnf_status} /></span>}>
            <dl className="space-y-1 text-sm">
              {[["Salary payable", f.salary_payable, `${Number(f.salary_days_payable)} days`], ["Leave encashment", f.leave_encashment, `${Number(f.el_balance_days)} EL days × Basic/${b.encashment_divisor ?? 26}`],
                ["Other payables", f.other_payables], ["Notice recovery", -f.notice_recovery], ["Other recoveries", -f.other_recoveries]].map(([k, v, hint]) => (
                <div key={k as string} className="flex justify-between"><dt>{k}{hint && <span className="ml-1 text-xs text-subtle">({hint})</span>}</dt><dd className={Number(v) < 0 ? "text-red-600" : ""}>{fmtMoney(v as number)}</dd></div>
              ))}
              <div className="mt-2 flex justify-between border-t border-line-strong pt-2 text-lg font-bold"><dt>Net FnF</dt><dd className="text-primary">{fmtMoney(f.net_fnf)}</dd></div>
            </dl>
            {b.unreturned_assets?.length > 0 && <p className="mt-2 text-xs text-amber-700">Unreturned assets: {b.unreturned_assets.map((a: any) => a.asset_tag).join(", ")}</p>}
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              {!locked && <Button variant="secondary" loading={calc.isPending} onClick={() => calc.mutate(undefined)}>{f.fnf_status === "pending" ? "Calculate FnF" : "Recalculate"}</Button>}
              {f.fnf_status === "calculated" && <Button loading={approve.isPending} onClick={() => approve.mutate(undefined)}>Approve FnF</Button>}
              {f.fnf_status === "approved" && <Button loading={paid.isPending} onClick={() => confirm("Mark the FnF paid and the employee exited?") && paid.mutate(undefined)}>Mark paid</Button>}
            </div>
          </Card>
          <ChecklistPanel employeeId={f.employee_id} kind="exit" />
        </div>
      </div>
    </Modal>
  );
}

export default function Exits() {
  const emps = useEmployees(true);
  const [tab, setTab] = useTabParam<"resignation" | "clearance" | "completed">("resignation");
  const [open, setOpen] = useState<string | null>(null);
  const [init, setInit] = useState(false);
  const q = useQuery({ queryKey: ["exits", "list"], queryFn: async () => unwrap(await supabase.from("employee_exits").select("*").order("last_working_day", { ascending: false })) as any[] });
  const today = todayISO();
  const all = q.data ?? [];
  const groups = {
    resignation: all.filter((r) => r.fnf_status !== "paid" && r.last_working_day > today),
    clearance: all.filter((r) => r.fnf_status !== "paid" && r.last_working_day <= today),
    completed: all.filter((r) => r.fnf_status === "paid"),
  };
  const status = (r: any) => r.fnf_status === "paid" ? <Badge value="approved" label="Completed" />
    : tab === "clearance" ? <Badge value={r.fnf_status === "approved" ? "approved" : "pending"} label={r.fnf_status === "approved" ? "FnF approved" : r.fnf_status === "calculated" ? "FnF calculated" : "In Progress"} />
    : <Badge value={r.resignation_accepted ? "issued" : "pending"} label={r.resignation_accepted ? "Serving notice" : "To accept"} />;
  return (
    <Panel title="Exit Management" action={<Button onClick={() => setInit(true)}><Plus className="h-4 w-4" /> Initiate Exit</Button>}>
      <Tabs variant="underline" value={tab} onChange={setTab} tabs={[
        { id: "resignation", label: `Resignation (${groups.resignation.length})` }, { id: "clearance", label: `Clearance (${groups.clearance.length})` }, { id: "completed", label: `Completed (${groups.completed.length})` },
      ]} />
      <DataTable rows={groups[tab]} loading={q.isLoading} rowKey={(r) => r.id} onRowClick={(r) => setOpen(r.id)} empty={<Empty title="Nothing here" />} columns={[
        { key: "e", header: "Employee", cell: (r) => <b>{empName(emps.data, r.employee_id)}</b> },
        { key: "r", header: "Reason", cell: (r) => <span className="line-clamp-1 max-w-xs">{r.reason || titleCase(r.separation_type)}</span> },
        { key: "l", header: "Last Working", cell: (r) => fmtDate(r.last_working_day) },
        { key: "f", header: "Net FnF", cell: (r) => r.fnf_status === "pending" ? "—" : fmtMoney(r.net_fnf) },
        { key: "s", header: "Status", cell: status },
      ]} />
      {open && <ExitDetail id={open} onClose={() => setOpen(null)} />}
      {init && <InitiateExitModal onClose={() => setInit(false)} />}
    </Panel>
  );
}
