import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Banknote, Briefcase, CalendarDays, ChevronRight, Clock, Download, Target, Users } from "lucide-react";
import { supabase, unwrap } from "../lib/supabase";
import { useDepartments, useLeaveTypes, useRegions, useTabParam } from "../lib/data";
import { fmtDate, titleCase, todayISO } from "../lib/format";
import { Badge, Button, DataTable, Empty, Input, Panel, Select } from "../components/ui";
import { AttendanceReport, BarList, PayrollHistory, downloadCsv } from "./Reports";

const REPORTS = [
  { id: "headcount", label: "Headcount Report", icon: Users, tone: "bg-[#f4f0ff] text-[#6d4ce6]" },
  { id: "attendance", label: "Attendance Report", icon: Clock, tone: "bg-[#eefaf2] text-green-700" },
  { id: "leave", label: "Leave Report", icon: CalendarDays, tone: "bg-[#fff6e9] text-[#c26d00]" },
  { id: "payroll", label: "Payroll Summary", icon: Banknote, tone: "bg-[#edf4fd] text-[#2f80ed]" },
  { id: "recruitment", label: "Recruitment Report", icon: Briefcase, tone: "bg-[#fff0f2] text-[#e5484d]" },
  { id: "performance", label: "Performance Report", icon: Target, tone: "bg-[#fff0f2] text-[#e5484d]" },
] as const;
type Rep = (typeof REPORTS)[number]["id"] | "";

function Headcount() {
  const depts = useDepartments();
  const regions = useRegions();
  const [status, setStatus] = useState("current");
  const q = useQuery({
    queryKey: ["reports", "headcount"],
    queryFn: async () => unwrap(await supabase.from("employees").select("id, emp_code, full_name, email, phone, status, department_id, region_id, employment_type, date_of_joining, date_of_exit, confirmation_date, reporting_manager_id, designations(title)").order("emp_code")) as any[],
  });
  const all = q.data ?? [];
  const rows = all.filter((e) => status === "all" || (status === "current" ? ["active", "on_notice"].includes(e.status) : e.status === status));
  const dn = (id: string | null) => depts.data?.find((d) => d.id === id)?.name ?? "Unassigned";
  const byDept = Object.entries(rows.reduce<Record<string, number>>((m, e) => { const k = dn(e.department_id); m[k] = (m[k] ?? 0) + 1; return m; }, {})).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  const mgr = (id: string | null) => all.find((x) => x.id === id)?.full_name ?? "";
  const csv = () => downloadCsv(`headcount-${todayISO()}.csv`,
    ["Emp code", "Name", "Email", "Phone", "Department", "Designation", "Region", "Reporting manager", "Employment type", "Status", "Date of joining", "Confirmed on", "Date of exit"],
    rows.map((e) => [e.emp_code, e.full_name, e.email, e.phone, dn(e.department_id), e.designations?.title, regions.data?.find((r) => r.id === e.region_id)?.code, mgr(e.reporting_manager_id), titleCase(e.employment_type), titleCase(e.status), e.date_of_joining, e.confirmation_date, e.date_of_exit]));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-48"><Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: "current", label: "Current" }, { value: "exited", label: "Exited" }, { value: "all", label: "All" }]} /></div>
        <Button variant="secondary" onClick={csv} disabled={!rows.length}><Download className="h-4 w-4" /> Download CSV</Button>
      </div>
      <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
        <div className="rounded-lg border border-line p-4"><h3 className="mb-3 font-bold text-ink">By department ({rows.length})</h3><BarList rows={byDept} /></div>
        <DataTable rows={rows} loading={q.isLoading} rowKey={(r) => r.id} columns={[
          { key: "e", header: "Employee", cell: (r) => <div><b>{r.full_name}</b><div className="text-xs text-muted">{r.emp_code}</div></div> },
          { key: "d", header: "Department", cell: (r) => dn(r.department_id) },
          { key: "g", header: "Designation", cell: (r) => r.designations?.title ?? "—" },
          { key: "j", header: "Joined", cell: (r) => fmtDate(r.date_of_joining) },
          { key: "s", header: "Status", cell: (r) => <Badge value={r.status} /> },
        ]} />
      </div>
    </div>
  );
}

function LeaveReport() {
  const types = useLeaveTypes();
  const y = new Date().getFullYear();
  const [from, setFrom] = useState(`${y}-01-01`);
  const [to, setTo] = useState(todayISO());
  const [status, setStatus] = useState("approved");
  const q = useQuery({
    queryKey: ["reports", "leave", from, to, status],
    queryFn: async () => {
      let s = supabase.from("leave_requests").select("id, start_date, end_date, days, status, leave_type_id, reason, employees!leave_requests_employee_id_fkey(full_name, emp_code)").lte("start_date", to).gte("end_date", from).order("start_date", { ascending: false });
      if (status) s = s.eq("status", status);
      return unwrap(await s) as any[];
    },
  });
  const rows = q.data ?? [];
  const tn = (id: string) => types.data?.find((t) => t.id === id)?.name ?? "";
  const byType = Object.entries(rows.reduce<Record<string, number>>((m, r) => { const k = tn(r.leave_type_id); m[k] = (m[k] ?? 0) + Number(r.days); return m; }, {})).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  const csv = () => downloadCsv(`leave_${from}_${to}.csv`, ["Emp code", "Name", "Leave type", "From", "To", "Days", "Status", "Reason"],
    rows.map((r) => [r.employees?.emp_code, r.employees?.full_name, tn(r.leave_type_id), r.start_date, r.end_date, Number(r.days), r.status, r.reason]));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Input label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Input label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <div className="w-44"><Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: "", label: "All" }, ...["approved", "pending", "rejected", "cancelled"].map((x) => ({ value: x, label: titleCase(x) }))]} /></div>
        <Button variant="secondary" onClick={csv} disabled={!rows.length}><Download className="h-4 w-4" /> Download CSV</Button>
      </div>
      <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
        <div className="rounded-lg border border-line p-4"><h3 className="mb-3 font-bold text-ink">Days by leave type</h3>{byType.length ? <BarList rows={byType} /> : <p className="text-sm text-muted">No leave in this period.</p>}</div>
        <DataTable rows={rows} loading={q.isLoading} rowKey={(r) => r.id} empty={<Empty title="No leave in this period" />} columns={[
          { key: "e", header: "Employee", cell: (r) => <div><b>{r.employees?.full_name}</b><div className="text-xs text-muted">{r.employees?.emp_code}</div></div> },
          { key: "t", header: "Leave type", cell: (r) => tn(r.leave_type_id) },
          { key: "d", header: "Dates", cell: (r) => `${fmtDate(r.start_date, "dd MMM")} – ${fmtDate(r.end_date)}` },
          { key: "n", header: "Days", cell: (r) => Number(r.days) },
          { key: "s", header: "Status", cell: (r) => <Badge value={r.status} /> },
        ]} />
      </div>
    </div>
  );
}

function RecruitmentReport() {
  const depts = useDepartments();
  const jobs = useQuery({ queryKey: ["recruitment", "jobs"], queryFn: async () => unwrap(await supabase.from("job_openings").select("*").order("created_at", { ascending: false })) as any[] });
  const cands = useQuery({ queryKey: ["recruitment", "candidates"], queryFn: async () => unwrap(await supabase.from("candidates").select("*")) as any[] });
  const STG = ["applied", "shortlisted", "interview", "offer", "hired", "rejected"];
  const rows = (jobs.data ?? []).map((j) => {
    const c = (cands.data ?? []).filter((x) => x.job_id === j.id);
    return { ...j, total: c.length, ...Object.fromEntries(STG.map((s) => [s, c.filter((x) => x.stage === s).length])) } as any;
  });
  const dn = (id: string | null) => depts.data?.find((d) => d.id === id)?.name ?? "—";
  const csv = () => downloadCsv(`recruitment-${todayISO()}.csv`, ["Position", "Department", "Openings", "Status", "Applications", ...STG.map(titleCase)],
    rows.map((r) => [r.title, dn(r.department_id), r.positions, r.status, r.total, ...STG.map((s) => r[s])]));
  return (
    <div className="space-y-4">
      <Button variant="secondary" onClick={csv} disabled={!rows.length}><Download className="h-4 w-4" /> Download CSV</Button>
      <DataTable rows={rows} loading={jobs.isLoading} rowKey={(r) => r.id} empty={<Empty title="No positions yet" />} columns={[
        { key: "t", header: "Position", cell: (r) => <b>{r.title}</b> },
        { key: "d", header: "Department", cell: (r) => dn(r.department_id) },
        { key: "a", header: "Applications", cell: (r) => r.total },
        ...STG.map((s) => ({ key: s, header: titleCase(s), cell: (r: any) => r[s] })),
        { key: "s", header: "Status", cell: (r) => <Badge value={r.status === "open" ? "approved" : r.status === "on_hold" ? "pending" : "closed"} label={r.status === "open" ? "Active" : titleCase(r.status)} /> },
      ]} />
    </div>
  );
}

function PerformanceReport() {
  const y = new Date().getFullYear();
  const [year, setYear] = useState(y);
  const q = useQuery({ queryKey: ["reports", "kra", year], queryFn: async () => unwrap(await supabase.from("kra_review_scores").select("*").eq("year", year).order("quarter")) as any[] });
  const rows = q.data ?? [];
  const byRating = Object.entries(rows.filter((r) => r.rating).reduce<Record<string, number>>((m, r) => { m[r.rating] = (m[r.rating] ?? 0) + 1; return m; }, {})).map(([label, value]) => ({ label, value }));
  const csv = () => downloadCsv(`performance-${year}.csv`, ["Emp code", "Name", "Quarter", "Stage", "KRAs", "Score", "Rating"],
    rows.map((r) => [r.emp_code, r.full_name, `Q${r.quarter}`, r.status, r.kra_count, r.score, r.rating]));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-32"><Input label="Year" type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} /></div>
        <Button variant="secondary" onClick={csv} disabled={!rows.length}><Download className="h-4 w-4" /> Download CSV</Button>
      </div>
      <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
        <div className="rounded-lg border border-line p-4"><h3 className="mb-3 font-bold text-ink">Ratings</h3>{byRating.length ? <BarList rows={byRating} /> : <p className="text-sm text-muted">No ratings yet.</p>}</div>
        <DataTable rows={rows} loading={q.isLoading} rowKey={(r) => r.review_id} empty={<Empty title={`No reviews in ${year}`} />} columns={[
          { key: "e", header: "Employee", cell: (r) => <div><b>{r.full_name}</b><div className="text-xs text-muted">{r.emp_code}</div></div> },
          { key: "q", header: "Quarter", cell: (r) => `Q${r.quarter}` },
          { key: "s", header: "Stage", cell: (r) => titleCase(r.status) },
          { key: "sc", header: "Score", cell: (r) => (r.score != null ? <b>{Number(r.score)}</b> : "—") },
          { key: "r", header: "Rating", cell: (r) => r.rating ?? "—" },
        ]} />
      </div>
    </div>
  );
}

const VIEWS: Record<Exclude<Rep, "">, () => ReactNode> = {
  headcount: () => <Headcount />, attendance: () => <AttendanceReport />, leave: () => <LeaveReport />,
  payroll: () => <PayrollHistory />, recruitment: () => <RecruitmentReport />, performance: () => <PerformanceReport />,
};

export default function HrReports() {
  const [rep, setRep] = useTabParam<Rep>("", "report");
  const current = REPORTS.find((r) => r.id === rep);
  if (!current) return (
    <Panel title="Reports & Analytics">
      <ul className="divide-y divide-line">
        {REPORTS.map(({ id, label, icon: Icon, tone }) => (
          <li key={id}>
            <button onClick={() => setRep(id)} className="flex min-h-14 w-full items-center gap-3 px-1 text-left hover:bg-surface/50">
              <span className={`flex h-9 w-9 items-center justify-center rounded-md ${tone}`} aria-hidden><Icon className="h-5 w-5" /></span>
              <span className="flex-1 font-semibold text-ink">{label}</span>
              <ChevronRight className="h-4 w-4 text-muted" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
  return (
    <Panel title={current.label} action={<button onClick={() => setRep("")} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary hover:underline"><ArrowLeft className="h-4 w-4" /> All reports</button>}>
      {VIEWS[current.id]()}
    </Panel>
  );
}
