import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Download } from "lucide-react";
import { rpc, supabase, unwrap } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import HrReports from "./HrReports";
import { fmtDate, fmtMoney, MONTHS } from "../lib/format";
import { Badge, Button, Card, DataTable, Empty, ErrorNote, Input, PageHeader, Spinner, Stat, Tabs } from "../components/ui";

export function downloadCsv(name: string, header: string[], rows: (string | number | null | undefined)[][]) {
  const esc = (v: unknown) => { const t = v == null ? "" : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const blob = new Blob([[header, ...rows].map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

interface AttRow { employee_id: string; emp_code: string; full_name: string; department: string | null; region: string; working_days: number; present: number; half_day: number; absent: number; wfh: number; late_marks: number; paid_leave: number; unpaid_leave: number; leave_by_type: Record<string, number>; unmarked: number }

export function AttendanceReport() {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const [from, setFrom] = useState(iso(first));
  const [to, setTo] = useState(iso(now));
  const q = useQuery({ queryKey: ["attendance_report", from, to], queryFn: () => rpc<AttRow[]>("attendance_report", { _from: from, _to: to }) });
  const rows = q.data ?? [];
  const sum = (k: keyof AttRow) => rows.reduce((s, r) => s + Number(r[k] ?? 0), 0);
  const types = [...new Set(rows.flatMap((r) => Object.keys(r.leave_by_type ?? {})))].sort();
  const exportCsv = () => downloadCsv(`attendance-leave_${from}_${to}.csv`,
    ["Emp code", "Name", "Department", "Region", "Working days", "Present", "Half day", "Absent", "Not marked", "WFH", "Late marks", "Paid leave", "Unpaid leave", ...types.map((t) => `${t} days`)],
    rows.map((r) => [r.emp_code, r.full_name, r.department, r.region, r.working_days, r.present, r.half_day, r.absent, r.unmarked, r.wfh, r.late_marks, r.paid_leave, r.unpaid_leave, ...types.map((t) => r.leave_by_type?.[t] ?? 0)]));
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <Input label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Input label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <Button variant="secondary" disabled={!rows.length} onClick={exportCsv}><Download className="h-4 w-4" /> Download CSV</Button>
      </div>
      {q.error ? <ErrorNote error={q.error} /> : <>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
          <Stat label="Employees" value={rows.length} />
          <Stat label="Absent days" value={sum("absent")} />
          <Stat label="Days not marked" value={sum("unmarked")} hint="Working days with no attendance or leave" />
          <Stat label="Late marks" value={sum("late_marks")} />
          <Stat label="Leave taken" value={sum("paid_leave") + sum("unpaid_leave")} hint={`${sum("unpaid_leave")} unpaid`} />
        </div>
        <DataTable rows={rows} loading={q.isLoading} rowKey={(r) => r.employee_id} empty={<Empty title="No employees in this period" />} columns={[
          { key: "e", header: "Employee", cell: (r) => <div><b>{r.full_name}</b><div className="text-xs text-subtle">{r.emp_code} · {r.department ?? "No department"} · {r.region}</div></div> },
          { key: "w", header: "Working days", cell: (r) => r.working_days },
          { key: "p", header: "Present", cell: (r) => <>{r.present}{r.half_day > 0 && <span className="text-xs text-subtle"> + {r.half_day} half</span>}</> },
          { key: "a", header: "Absent", cell: (r) => r.absent ? <b className="text-red-600">{r.absent}</b> : 0 },
          { key: "u", header: "Not marked", cell: (r) => r.unmarked ? <b className="text-amber-700">{r.unmarked}</b> : 0 },
          { key: "h", header: "WFH", cell: (r) => r.wfh },
          { key: "l", header: "Late", cell: (r) => r.late_marks >= 3 ? <b className="text-amber-700">{r.late_marks}</b> : r.late_marks },
          { key: "lv", header: "Leave", cell: (r) => Object.keys(r.leave_by_type ?? {}).length ? Object.entries(r.leave_by_type).map(([k, v]) => `${k} ${v}`).join(" · ") : "—" },
        ]} />
      </>}
    </div>
  );
}

interface RunRow { id: string; month: number; year: number; status: string; employee_count: number; total_gross: number; total_deductions: number; total_reimbursements: number; total_net: number; total_employer_cost: number; payment_date: string | null; payment_reference: string | null }

export function PayrollHistory() {
  const q = useQuery({ queryKey: ["payroll", "history"], queryFn: async () => unwrap(await supabase.from("payroll_runs").select("*").order("year", { ascending: false }).order("month", { ascending: false }).limit(24)) as RunRow[] });
  const rows = q.data ?? [];
  const paid = rows.filter((r) => r.status === "paid");
  const exportCsv = () => downloadCsv("payroll-history.csv",
    ["Month", "Status", "Employees", "Gross", "Deductions", "Reimbursements", "Net payout", "Employer cost", "Paid on", "Reference"],
    rows.map((r) => [`${MONTHS[r.month - 1]} ${r.year}`, r.status, r.employee_count, r.total_gross, r.total_deductions, r.total_reimbursements, r.total_net, r.total_employer_cost, r.payment_date, r.payment_reference]));
  return (
    <div className="space-y-5">
      <div className="flex justify-end"><Button variant="secondary" disabled={!rows.length} onClick={exportCsv}><Download className="h-4 w-4" /> Download CSV</Button></div>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat label="Runs (last 24)" value={rows.length} />
        <Stat label="Paid runs" value={paid.length} />
        <Stat label="Net paid out" value={fmtMoney(paid.reduce((s, r) => s + Number(r.total_net), 0))} />
        <Stat label="Employer cost (paid)" value={fmtMoney(paid.reduce((s, r) => s + Number(r.total_employer_cost), 0))} />
      </div>
      <DataTable rows={rows} loading={q.isLoading} rowKey={(r) => r.id} empty={<Empty title="No payroll runs yet" />} columns={[
        { key: "m", header: "Month", cell: (r) => <b>{MONTHS[r.month - 1]} {r.year}</b> },
        { key: "s", header: "Status", cell: (r) => <Badge value={r.status} /> },
        { key: "c", header: "Employees", cell: (r) => r.employee_count },
        { key: "g", header: "Gross", cell: (r) => fmtMoney(r.total_gross) },
        { key: "d", header: "Deductions", cell: (r) => fmtMoney(r.total_deductions) },
        { key: "n", header: "Net payout", cell: (r) => <b>{fmtMoney(r.total_net)}</b> },
        { key: "e", header: "Employer cost", cell: (r) => fmtMoney(r.total_employer_cost) },
        { key: "p", header: "Paid", cell: (r) => r.payment_date ? <div>{fmtDate(r.payment_date)}<div className="text-xs text-subtle">{r.payment_reference}</div></div> : "—" },
      ]} />
    </div>
  );
}

/** Single-series horizontal bars: one hue, thin marks, value in text ink, hover title. */
export function BarList({ rows, format = (v: number) => String(v) }: { rows: { label: string; value: number }[]; format?: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <Empty title="No data" />;
  return (
    <ul className="space-y-2" role="list">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(90px,140px)_1fr_auto] items-center gap-3 text-sm" title={`${r.label}: ${format(r.value)}`}>
          <span className="truncate text-muted">{r.label}</span>
          <span className="h-3 rounded-r-[4px] bg-primary transition-all duration-500 ease-brand" style={{ width: `${(r.value / max) * 100}%`, minWidth: r.value ? 4 : 0 }} aria-hidden />
          <span className="tabular-nums font-semibold">{format(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Single-series column chart for 12 months; baseline-anchored, 4px rounded tops. */
function MonthColumns({ values, format }: { values: number[]; format: (v: number) => string }) {
  const max = Math.max(1, ...values);
  return (
    <div>
      <div className="flex h-40 items-end gap-[2px] border-b border-line-strong">
        {values.map((v, i) => (
          <div key={i} className="group relative flex h-full flex-1 items-end" title={`${MONTHS[i]}: ${format(v)}`}>
            <div className="w-full rounded-t-[4px] bg-primary/85 transition-colors group-hover:bg-primary" style={{ height: `${(v / max) * 100}%`, minHeight: v ? 2 : 0 }} />
            <span className="pointer-events-none absolute -top-6 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-ink px-1.5 py-0.5 text-[11px] text-white group-hover:block">{format(v)}</span>
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-[2px] text-center text-[10px] text-subtle">{MONTHS.map((m) => <span key={m} className="flex-1">{m.slice(0, 1)}</span>)}</div>
    </div>
  );
}

function ReportsStandard() {
  const [tab, setTab] = useState<"overview" | "attendance" | "payroll">("overview");
  return (
    <div>
      <PageHeader title="Reports" subtitle="Company-wide headcount, attendance, leave, payroll and spend" />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "overview", label: "Overview" }, { id: "attendance", label: "Attendance & leave" }, { id: "payroll", label: "Payroll history" }]} />
      {tab === "overview" && <Overview />}
      {tab === "attendance" && <AttendanceReport />}
      {tab === "payroll" && <PayrollHistory />}
    </div>
  );
}

function Overview() {
  const y = new Date().getFullYear();
  const [from, setFrom] = useState(`${y}-01-01`);
  const [to, setTo] = useState(`${y}-12-31`);
  const q = useQuery({ queryKey: ["hr_dashboard", from, to], queryFn: () => rpc<any>("hr_dashboard", { _from: from, _to: to }) });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorNote error={q.error} />;
  const d = q.data;
  const h = d.headcount;
  const a = d.alerts;
  const leaveMonths = Array.from({ length: 12 }, (_, i) => {
    const m = d.leave_by_month.find((x: any) => x.month === i + 1);
    return m ? Object.values(m.by_type as Record<string, number>).reduce((s, v) => s + Number(v), 0) : 0;
  });
  const alertList: [string, number, string][] = [
    ["Pending leave requests", a.pending_leave_requests, "/approvals"], ["Pending reimbursements", a.pending_reimbursements, "/approvals"],
    ["Probation ending in 30 days", a.probation_ending_30_days, "/employees"], ["Incomplete joining documents", a.incomplete_documents, "/employees"],
    ["Exit checklists incomplete", a.exit_checklists_incomplete, "/exits"], ["FnF pending", a.fnf_pending, "/exits"],
    ["Payroll runs not paid", a.salary_payment_pending, "/payroll"], ["Insurance renew soon", a.insurance_renew_soon, "/insurance"],
    ["Insurance expired", a.insurance_expired, "/insurance"], ["Compliance due in 7 days", a.compliance_due_7_days, "/compliance"],
    ["Policies awaiting approval", a.policies_pending_approval, "/policies"], ["Active PIPs", a.active_pips, "/kra"],
  ];
  const ps = d.payroll_snapshot;

  return (
    <div>
      <div className="mb-5 flex flex-wrap gap-2"><Input label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /><Input label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>

      <div className="mb-5 grid grid-cols-2 gap-4 md:grid-cols-5">
        <Stat label="Active" value={h.active} />
        <Stat label="On probation" value={h.on_probation} />
        <Stat label="On notice" value={h.on_notice} />
        <Stat label="Exited" value={h.exited} />
        <Stat label="Onboarding" value={d.onboarding.in_progress + d.onboarding.not_started} hint={`${d.onboarding.completed} completed`} />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card title={<span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4" /> Needs attention</span>}>
          <ul className="divide-y divide-line">
            {alertList.map(([k, v, to]) => (
              <li key={k}><Link to={to} className="flex min-h-11 items-center justify-between gap-2 hover:text-primary"><span>{k}</span><span className={`rounded-full px-2 text-sm font-bold ${v ? "bg-amber-50 text-amber-800" : "text-subtle"}`}>{v}</span></Link></li>
            ))}
          </ul>
        </Card>
        <Card title="Headcount by department" className="lg:col-span-2">
          <BarList rows={d.headcount.by_department.map((x: any) => ({ label: x.department, value: Number(x.active) + Number(x.on_notice) }))} />
          <h3 className="mb-2 mt-5 text-sm font-bold text-accent">By region</h3>
          <BarList rows={d.headcount.by_region.map((x: any) => ({ label: x.region, value: Number(x.count) }))} />
        </Card>

        <Card title={`Approved leave days by month · ${new Date(to).getFullYear()}`} className="lg:col-span-2">
          <MonthColumns values={leaveMonths} format={(v) => `${v} days`} />
          <details className="mt-3 text-sm"><summary className="min-h-11 cursor-pointer font-semibold text-primary">Table view by leave type</summary>
            <DataTable rows={d.leave_by_month} rowKey={(r: any) => String(r.month)} columns={[
              { key: "m", header: "Month", cell: (r: any) => MONTHS[r.month - 1] },
              { key: "t", header: "Days by type", cell: (r: any) => Object.entries(r.by_type).map(([k, v]) => `${k} ${v}`).join(" · ") },
            ]} />
          </details>
        </Card>
        <Card title="Latest KRA rating distribution">
          <BarList rows={d.kra_distribution.map((x: any) => ({ label: x.rating, value: Number(x.employees) }))} />
        </Card>

        <Card title={ps ? `Payroll · ${MONTHS[new Date(ps.month).getMonth()]} ${new Date(ps.month).getFullYear()}` : "Payroll"}>
          {ps ? (
            <dl className="space-y-1 text-sm">
              {[["Status", ps.status], ["Employees", ps.employees], ["Gross", fmtMoney(ps.earned_gross)], ["Deductions", fmtMoney(ps.deductions)], ["Reimbursements", fmtMoney(ps.reimbursements)], ["Net pay", fmtMoney(ps.net_pay)], ["Employer cost", fmtMoney(ps.employer_cost)]].map(([k, v]) => (
                <div key={k} className="flex justify-between"><dt className="text-subtle">{k}</dt><dd className="font-semibold capitalize">{v}</dd></div>
              ))}
            </dl>
          ) : <Empty title="No payroll for the selected month" />}
        </Card>
        <Card title="Top monthly CTC" className="lg:col-span-2">
          <BarList rows={d.top_ctc.map((x: any) => ({ label: x.name, value: Number(x.monthly_ctc) }))} format={(v) => fmtMoney(v)} />
        </Card>

        <Card title="Spend vs budget" className="lg:col-span-3">
          <DataTable rows={d.monthly} rowKey={(r: any) => String(r.month_start)} empty={<Empty title="No spend data" hint="Add monthly budgets in Settings → Budgets." />} columns={[
            { key: "m", header: "Month", cell: (r: any) => r.label },
            { key: "b", header: "Budget", cell: (r: any) => fmtMoney(r.budget) },
            { key: "s", header: "Salary", cell: (r: any) => fmtMoney(r.salary) },
            { key: "a", header: "Assets", cell: (r: any) => fmtMoney(r.assets) },
            { key: "r", header: "Reimbursements", cell: (r: any) => fmtMoney(r.reimbursements) },
            { key: "i", header: "Insurance", cell: (r: any) => fmtMoney(r.insurance) },
            { key: "o", header: "Other", cell: (r: any) => fmtMoney(r.other) },
            { key: "t", header: "Total actual", cell: (r: any) => <b className={Number(r.budget) && Number(r.total_actual) > Number(r.budget) ? "text-red-600" : ""}>{fmtMoney(r.total_actual)}</b> },
          ]} />
        </Card>
      </div>
    </div>
  );
}

export default function Reports() {
  const { is } = useAuth();
  return is("hr") && !is("super_admin") ? <HrReports /> : <ReportsStandard />;
}
