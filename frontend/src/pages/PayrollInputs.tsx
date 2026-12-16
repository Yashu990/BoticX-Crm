import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Download, Send } from "lucide-react";
import { rpc } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useAction } from "../lib/data";
import { fmtDate, fmtDateTime, fmtMoney, MONTHS } from "../lib/format";
import { Badge, Button, Card, DataTable, ErrorNote, Input, Modal, PageHeader, Textarea } from "../components/ui";
import { downloadCsv } from "./Reports";

export interface InputRow {
  employee_id: string; emp_code: string; full_name: string; department: string | null; region: string;
  working_days: number; present: number; half_day: number; absent: number; wfh: number; late_marks: number;
  paid_leave: number; unpaid_leave: number; unmarked: number; lop_estimate: number;
  joined_this_month: boolean; exiting_this_month: boolean; date_of_joining: string; date_of_exit: string | null;
  has_salary: boolean; salary_change: { effective_from: string; annual_gross: number } | null;
  earnings: number; deductions: number; pending_leave: number; pending_corrections: number;
}
export interface Inputs {
  month: number; year: number; from: string; to: string; strict_attendance: boolean; rows: InputRow[];
  submission: { submitted_at: string; notes: string | null; submitted_by: string | null } | null; payroll_status: string | null;
}

function prevMonth() {
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function usePayrollInputs(month: number, year: number) {
  return useQuery({ queryKey: ["payroll_inputs", year, month], queryFn: () => rpc<Inputs>("payroll_inputs", { _month: month, _year: year }) });
}

export default function PayrollInputs() {
  const { isHr } = useAuth();
  const [ym, setYm] = useState(prevMonth());
  const [send, setSend] = useState(false);
  const [notes, setNotes] = useState("");
  const [year, month] = ym.split("-").map(Number);
  const q = usePayrollInputs(month, year);
  const submit = useAction(() => rpc("submit_payroll_inputs", { _month: month, _year: year, _notes: notes || null }),
    { success: "Payroll inputs sent to Accounts", invalidate: [["payroll_inputs"], ["hr_actions"]], onDone: () => setSend(false) });

  const d = q.data;
  const rows = d?.rows ?? [];
  const blockers = rows.filter((r) => !r.has_salary).length;
  const pendings = rows.reduce((s, r) => s + r.pending_leave + r.pending_corrections, 0);
  const totals = rows.reduce((t, r) => ({ lop: t.lop + Number(r.lop_estimate), earn: t.earn + Number(r.earnings), ded: t.ded + Number(r.deductions) }), { lop: 0, earn: 0, ded: 0 });
  const locked = d?.payroll_status === "approved" || d?.payroll_status === "paid";

  const exportCsv = () => downloadCsv(`payroll-inputs-${ym}.csv`,
    ["Emp code", "Name", "Department", "Region", "Working days", "Present", "Half day", "Absent", "WFH", "Late marks", "Paid leave", "Unpaid leave", "Unmarked", "LOP days (est.)", "Joined", "Exit", "Salary change from", "Earnings", "Deductions"],
    rows.map((r) => [r.emp_code, r.full_name, r.department, r.region, r.working_days, r.present, r.half_day, r.absent, r.wfh, r.late_marks, r.paid_leave,
      r.unpaid_leave, r.unmarked, r.lop_estimate, r.joined_this_month ? r.date_of_joining : "", r.exiting_this_month ? r.date_of_exit : "",
      r.salary_change?.effective_from, r.earnings, r.deductions]));

  return (
    <div>
      <PageHeader title="Payroll inputs" subtitle="HR checks the month's attendance, leave, joiners, exits and changes, then sends them to Accounts to run payroll."
        actions={<>
          <Button variant="secondary" onClick={exportCsv} disabled={!rows.length}><Download className="h-4 w-4" /> CSV</Button>
          {isHr && <Button onClick={() => setSend(true)} disabled={!rows.length || locked}><Send className="h-4 w-4" /> {d?.submission ? "Send again" : "Send to Accounts"}</Button>}
        </>} />

      <div className="mb-4 flex flex-wrap items-end gap-4">
        <div className="w-[200px]"><Input label="Payroll month" type="month" value={ym} onChange={(e) => setYm(e.target.value)} /></div>
        {d?.submission
          ? <Badge value="approved" label={`Sent ${fmtDateTime(d.submission.submitted_at)}${d.submission.submitted_by ? ` by ${d.submission.submitted_by}` : ""}`} />
          : <Badge value="pending" label="Not sent to Accounts yet" />}
        {d?.payroll_status && <Badge value={d.payroll_status} label={`Payroll: ${d.payroll_status}`} />}
      </div>
      {q.error && <ErrorNote error={q.error} />}

      {d && (
        <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[["Employees", rows.length], ["LOP days (estimate)", totals.lop], ["Earnings added", fmtMoney(totals.earn)], ["Deductions added", fmtMoney(totals.ded)]].map(([k, v]) => (
            <div key={k} className="rounded-lg bg-white p-4 shadow-card"><div className="text-sm text-muted">{k}</div><div className="text-2xl font-bold tabular-nums text-ink">{v}</div></div>
          ))}
        </div>
      )}

      {(blockers > 0 || pendings > 0) && (
        <div className="mb-4 flex items-start gap-2 rounded-md bg-amber-50 p-3 text-sm text-amber-800" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <div>
            {blockers > 0 && <div>{blockers} employee(s) have no salary set up. Payroll will skip them until Accounts or the Director adds one.</div>}
            {pendings > 0 && <div>{pendings} leave or attendance request(s) in this month are still pending. <Link to="/approvals" className="font-semibold underline">Decide them</Link> before sending.</div>}
            {d?.strict_attendance === false && <div>Unmarked days are not counted as LOP (company setting).</div>}
          </div>
        </div>
      )}

      <DataTable rows={rows} loading={q.isLoading} rowKey={(r) => r.employee_id} columns={[
        { key: "e", header: "Employee", cell: (r) => (
          <div>
            <Link to={`/employees/${r.employee_id}`} className="font-semibold hover:underline">{r.full_name}</Link>
            <div className="text-xs text-subtle">{r.emp_code} · {r.department ?? "—"}</div>
            <div className="mt-1 flex flex-wrap gap-1">
              {r.joined_this_month && <Badge value="active" label={`Joined ${fmtDate(r.date_of_joining, "dd MMM")}`} />}
              {r.exiting_this_month && <Badge value="on_notice" label={`Exit ${fmtDate(r.date_of_exit, "dd MMM")}`} />}
              {r.salary_change && <Badge value="approved" label={`New salary from ${fmtDate(r.salary_change.effective_from, "dd MMM")}`} />}
              {!r.has_salary && <Badge value="rejected" label="No salary" />}
            </div>
          </div>
        ) },
        { key: "wd", header: "Working days", cell: (r) => r.working_days, className: "text-right" },
        { key: "p", header: "Present", cell: (r) => <span>{r.present}{r.half_day > 0 && <span className="text-subtle"> + {r.half_day} half</span>}</span>, className: "text-right" },
        { key: "l", header: "Leave (paid / unpaid)", cell: (r) => `${r.paid_leave} / ${r.unpaid_leave}`, className: "text-right" },
        { key: "a", header: "Absent / unmarked", cell: (r) => `${r.absent} / ${r.unmarked}`, className: "text-right" },
        { key: "lt", header: "Late", cell: (r) => r.late_marks, className: "text-right" },
        { key: "lop", header: "LOP days", cell: (r) => <b>{r.lop_estimate}</b>, className: "text-right" },
        { key: "adj", header: "Adjustments", cell: (r) => (Number(r.earnings) || Number(r.deductions)) ? <span className="text-sm">{Number(r.earnings) > 0 && <span className="text-green-700">+{fmtMoney(r.earnings)} </span>}{Number(r.deductions) > 0 && <span className="text-red-600">−{fmtMoney(r.deductions)}</span>}</span> : "—" },
        { key: "pd", header: "Pending", cell: (r) => (r.pending_leave + r.pending_corrections) ? <Badge value="pending" label={`${r.pending_leave + r.pending_corrections}`} /> : "—" },
      ]} />
      <p className="mt-3 text-xs text-subtle">LOP = unpaid leave + absent + ½ per half day + ½ day for every 3 late marks{d?.strict_attendance ? " + unmarked days" : ""}. Payroll recalculates this when Accounts runs it.</p>

      {send && d && (
        <Modal open title={`Send ${MONTHS[month - 1]} ${year} inputs to Accounts`} onClose={() => setSend(false)}>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit.mutate(undefined); }}>
            <Card><dl className="grid grid-cols-2 gap-2 text-sm">
              <dt className="text-muted">Employees</dt><dd className="text-right font-semibold">{rows.length}</dd>
              <dt className="text-muted">Joiners / exits</dt><dd className="text-right font-semibold">{rows.filter((r) => r.joined_this_month).length} / {rows.filter((r) => r.exiting_this_month).length}</dd>
              <dt className="text-muted">LOP days</dt><dd className="text-right font-semibold">{totals.lop}</dd>
              <dt className="text-muted">Still pending</dt><dd className="text-right font-semibold">{pendings}</dd>
            </dl></Card>
            <Textarea label="Notes for Accounts" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Rahul's salary revision is effective from the 15th" />
            <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setSend(false)}>Cancel</Button><Button type="submit" loading={submit.isPending}><Send className="h-4 w-4" /> Send</Button></div>
          </form>
        </Modal>
      )}
    </div>
  );
}
