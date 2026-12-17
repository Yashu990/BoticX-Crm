import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { endOfMonth, format, formatDistanceToNowStrict, subMonths } from "date-fns";
import {
  ArrowDownRight, ArrowRight, ArrowUpRight, Bell, CalendarDays, CheckCircle2, ChevronDown, ClipboardList, Clock, FileText,
  LogOut as ExitIcon, Search, Target, UserPlus, UserRound, Users, XCircle,
} from "lucide-react";
import { rpc, supabase, unwrap } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useEmployees } from "../lib/data";
import { fmtDate, MONTHS } from "../lib/format";
import { Avatar, ErrorNote, Spinner } from "../components/ui";
import { ICON, sentence, type DD } from "./DirectorDashboard";

export interface HrActions {
  leave_pending: number; corrections_pending: number; onboarding_tasks: number; documents_to_verify: number;
  appraisal_reviews: number; exit_clearance: number; probation_due: number; disciplinary_open: number;
  payroll_inputs_due: boolean; payroll_inputs_month: string;
  onboarding: { not_started: number; in_progress: number; completed: number; confirmed: number; on_probation: number };
  recruitment: { open_positions: number; open_jobs: number; applications: number; shortlisted: number; interview: number; offer: number };
}
export const useHrActions = () => useQuery({ queryKey: ["hr_actions"], queryFn: () => rpc<HrActions>("hr_actions") });

/* Colours as in the HR master UI */
const DEPT_COLORS = ["#2f80ed", "#22c55e", "#f5c542", "#a855f7", "#f472b6", "#cbd5e1"];
const TONES = {
  purple: { tile: "bg-[#f4f0ff]", icon: "bg-[#e6dcff] text-[#6d4ce6]" },
  green: { tile: "bg-[#eefaf2]", icon: "bg-[#d5f3df] text-[#16a34a]" },
  blue: { tile: "bg-[#edf4fd]", icon: "bg-[#d6e7fb] text-[#2f80ed]" },
  orange: { tile: "bg-[#fff6e9]", icon: "bg-[#fde7c4] text-[#e08a00]" },
  pink: { tile: "bg-[#fff0f2]", icon: "bg-[#fdd9df] text-[#e5484d]" },
  red: { tile: "bg-[#fff0f2]", icon: "bg-[#fdd9df] text-[#e5484d]" },
} as const;
type Tone = keyof typeof TONES;

function pct(now: number, prev: number) {
  if (!prev) return null;
  return ((now - prev) / prev) * 100;
}
function Change({ now, prev, suffix }: { now: number; prev: number; suffix?: string }) {
  const p = pct(now, prev);
  if (p == null || Math.abs(p) < 0.05) return <span className="text-xs text-muted">No change{suffix ? ` ${suffix}` : ""}</span>;
  const up = p > 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${up ? "text-green-700" : "text-red-600"}`}><Icon className="h-3.5 w-3.5" aria-hidden />{up ? "+" : ""}{p.toFixed(1)}%{suffix && <span className="ml-1 font-normal text-muted">{suffix}</span>}</span>;
}

function Tile({ tone, icon, label, value, foot, to }: { tone: Tone; icon: ReactNode; label: string; value: ReactNode; foot: ReactNode; to: string }) {
  const t = TONES[tone];
  return (
    <Link to={to} className={`flex items-center gap-4 rounded-lg p-4 transition-shadow duration-200 ease-brand hover:shadow-card ${t.tile}`}>
      <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-lg ${t.icon}`} aria-hidden>{icon}</span>
      <div className="min-w-0">
        <div className="text-sm font-semibold text-ink">{label}</div>
        <div className="text-[28px] font-bold leading-tight text-ink tabular-nums">{value}</div>
        <div>{foot}</div>
      </div>
    </Link>
  );
}

function Box({ title, action, children, className = "" }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg bg-white p-5 shadow-card ${className}`}>
      <div className="mb-4 flex items-center justify-between gap-3"><h2 className="min-w-0 text-lg font-bold text-ink">{title}</h2>{action}</div>
      {children}
    </section>
  );
}
const ViewAll = ({ to }: { to: string }) => <Link to={to} className="text-sm font-semibold text-primary hover:underline">View All</Link>;

function Donut({ parts, colors, center, sub }: { parts: { label: string; value: number }[]; colors: string[]; center: ReactNode; sub: string }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const r = 40, c = 2 * Math.PI * r, gap = parts.filter((p) => p.value).length > 1 ? 2 : 0;
  let off = 0;
  return (
    <div className="relative h-32 w-32 shrink-0">
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(", ")}>
        <circle cx="50" cy="50" r={r} fill="none" stroke="#eef0f4" strokeWidth="14" />
        {total > 0 && parts.map((p, i) => {
          const len = (p.value / total) * c;
          const el = p.value ? <circle key={p.label} cx="50" cy="50" r={r} fill="none" stroke={colors[i]} strokeWidth="14" strokeDasharray={`${Math.max(len - gap, 0.5)} ${c}`} strokeDashoffset={-off}><title>{`${p.label}: ${p.value}`}</title></circle> : null;
          off += len;
          return el;
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <div className="text-2xl font-bold text-ink tabular-nums">{center}</div>
        <div className="text-xs text-muted">{sub}</div>
      </div>
    </div>
  );
}

/** Headcount trend from joining / exit dates, so the range can be 3, 6 or 12 months. */
function useHeadcountTrend(months: number) {
  const q = useQuery({
    queryKey: ["employees", "trend-dates"],
    queryFn: async () => unwrap(await supabase.from("employees").select("date_of_joining, date_of_exit, status")) as { date_of_joining: string; date_of_exit: string | null; status: string }[],
  });
  return useMemo(() => {
    if (!q.data) return null;
    return Array.from({ length: months }, (_, i) => {
      const end = format(endOfMonth(subMonths(new Date(), months - 1 - i)), "yyyy-MM-dd");
      const value = q.data.filter((e) => e.date_of_joining <= end && (!e.date_of_exit || e.date_of_exit > end)).length;
      return { label: format(new Date(`${end}T00:00`), "MMM"), month: format(new Date(`${end}T00:00`), "MMM yyyy"), value };
    });
  }, [q.data, months]);
}

function Trend({ points }: { points: { label: string; month: string; value: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 340, H = 210, L = 30, R = 14, T = 24, B = 24;
  const vals = points.map((p) => p.value);
  const min = Math.min(...vals), max = Math.max(...vals);
  const step = Math.max(1, Math.ceil((max - min) / 4) || Math.ceil(max / 6) || 1);
  const lo = Math.max(0, Math.floor(min / step) * step - step), hi = lo + step * 6;
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(points.length - 1, 1);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.value)}`).join(" ");
  const shown = hover ?? points.length - 1;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={points.map((p) => `${p.month} ${p.value}`).join(", ")} onMouseLeave={() => setHover(null)}>
      {Array.from({ length: 7 }, (_, i) => lo + step * i).map((t) => (
        <g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#eef0f4" /><text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#5d5761">{t}</text></g>
      ))}
      <path d={`${line} L${x(points.length - 1)},${H - B} L${x(0)},${H - B} Z`} fill="#7c3aed" opacity="0.1" />
      <path d={line} fill="none" stroke="#7c3aed" strokeWidth="2.5" strokeLinejoin="round" />
      {points.map((p, i) => (
        <g key={p.month}>
          <text x={x(i)} y={H - 6} textAnchor="middle" fontSize="11" fill="#5d5761">{p.label}</text>
          <circle cx={x(i)} cy={y(p.value)} r="4.5" fill="#fff" stroke="#7c3aed" strokeWidth="2" />
          <rect x={x(i) - 18} y={T} width="36" height={H - T - B} fill="transparent" onMouseEnter={() => setHover(i)}><title>{`${p.month}: ${p.value} employees`}</title></rect>
        </g>
      ))}
      <g transform={`translate(${Math.min(Math.max(x(shown), L + 20), W - R - 20)}, ${y(points[shown].value) - 14})`} pointerEvents="none">
        <rect x="-20" y="-16" width="40" height="21" rx="6" fill="#7c3aed" />
        <text y="-1" textAnchor="middle" fontSize="12" fontWeight="700" fill="#fff">{points[shown].value}</text>
      </g>
    </svg>
  );
}

/* ---------- top bar: search, notifications, profile ---------- */
const SHORTCUTS = [
  { label: "Leave requests", to: "/leave?tab=all", words: "leave request apply" },
  { label: "Approvals", to: "/approvals", words: "approval request pending" },
  { label: "Attendance", to: "/attendance?tab=company", words: "attendance check in" },
  { label: "Payroll (Preparation)", to: "/payroll-inputs", words: "payroll salary" },
  { label: "Recruitment", to: "/recruitment", words: "recruitment job candidate position" },
  { label: "Reports & Analytics", to: "/reports", words: "report analytics" },
  { label: "Documents", to: "/documents", words: "document file" },
  { label: "Policies & Holiday", to: "/policies", words: "policy holiday" },
];

function SearchBox() {
  const nav = useNavigate();
  const emps = useEmployees();
  const ref = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const show = () => ref.current?.focus();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); show(); } };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  const t = q.trim().toLowerCase();
  const people = t ? (emps.data ?? []).filter((e) => `${e.full_name} ${e.emp_code} ${e.email}`.toLowerCase().includes(t)).slice(0, 5) : [];
  const pages = t ? SHORTCUTS.filter((s) => `${s.label} ${s.words}`.toLowerCase().includes(t)).slice(0, 4) : [];
  const go = (to: string) => { setQ(""); setOpen(false); nav(to); };
  return (
    <div className="relative w-full max-w-md">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
      <input ref={ref} value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder="Search employee, leave, request…" aria-label="Search"
        className="h-11 w-full rounded-lg border border-line-strong bg-white pl-9 pr-3 xl:pr-20 text-sm outline-none focus:border-primary" />
      <kbd className="pointer-events-none absolute hidden xl:block right-3 top-1/2 -translate-y-1/2 rounded bg-surface px-1.5 py-0.5 text-xs text-muted">Ctrl + K</kbd>
      {open && t && (
        <div className="absolute left-0 right-0 top-12 z-40 rounded-lg bg-white p-2 shadow-elevated">
          {!people.length && !pages.length && <p className="p-2 text-sm text-muted">No matches</p>}
          {people.map((e) => <button key={e.id} onMouseDown={() => go(`/employees/${e.id}`)} className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-surface"><Avatar name={e.full_name} size={28} /><span className="flex-1">{e.full_name}</span><span className="text-xs text-muted">{e.emp_code}</span></button>)}
          {pages.map((p) => <button key={p.to} onMouseDown={() => go(p.to)} className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-surface"><ArrowRight className="h-4 w-4 text-primary" aria-hidden />{p.label}</button>)}
        </div>
      )}
    </div>
  );
}

function Menu({ button, children, label }: { button: ReactNode; children: ReactNode; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <button aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 items-center gap-2 rounded-lg px-2 hover:bg-surface">{button}</button>
      {open && <div className="absolute right-0 top-12 z-40 w-72 rounded-lg bg-white p-2 shadow-elevated" onClick={() => setOpen(false)}>{children}</div>}
    </div>
  );
}

function TopBar({ a }: { a: HrActions }) {
  const { me, signOut } = useAuth();
  const notes = [
    { n: a.leave_pending, text: "leave request(s) waiting", to: "/leave?tab=all" },
    { n: a.corrections_pending, text: "attendance correction(s) waiting", to: "/approvals" },
    { n: a.documents_to_verify, text: "document(s) to verify", to: "/documents?tab=employee" },
    { n: a.onboarding_tasks, text: "onboarding task(s) open", to: "/onboarding" },
    { n: a.appraisal_reviews, text: "appraisal review(s) waiting", to: "/kra?tab=cycle" },
    { n: a.exit_clearance, text: "exit clearance(s) open", to: "/exits?tab=clearance" },
    { n: a.payroll_inputs_due ? 1 : 0, text: "month of payroll inputs not sent to Accounts", to: "/payroll-inputs" },
  ].filter((x) => x.n > 0);
  const item = "flex min-h-11 w-full items-center gap-2 rounded-md px-3 text-left text-sm hover:bg-surface";
  return (
    <div className="flex shrink-0 items-center gap-2">
      <div className="flex shrink-0 items-center gap-2">
      <Menu label="Notifications" button={<span className="relative flex h-11 w-11 items-center justify-center rounded-lg border border-line-strong bg-white"><Bell className="h-5 w-5" aria-hidden />{notes.length > 0 && <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-red-500" />}</span>}>
        <div className="px-3 py-2 text-sm font-bold text-ink">Notifications</div>
        {notes.length ? notes.map((x) => <Link key={x.to + x.text} to={x.to} className={item}><span className="font-bold tabular-nums text-primary">{x.n}</span> {x.text}</Link>) : <p className="px-3 pb-2 text-sm text-muted">You're all caught up.</p>}
      </Menu>
      <Menu label="Account menu" button={<><Avatar name={me?.full_name} url={me?.avatar_url} size={40} /><span className="hidden text-left sm:block"><span className="block text-sm font-bold text-ink">{me?.first_name ?? "HR"}</span><span className="block text-xs text-muted">Human Resources</span></span><ChevronDown className="h-4 w-4 text-muted" aria-hidden /></>}>
        <Link to="/profile" className={item}>My profile</Link>
        <Link to="/attendance?tab=mine" className={item}>My attendance</Link>
        <Link to="/payslips" className={item}>My payslips</Link>
        <Link to="/expenses" className={item}>Reimbursements</Link>
        <button onClick={signOut} className={`${item} text-red-600`}>Sign out</button>
      </Menu>
      </div>
    </div>
  );
}

/* ---------- page ---------- */
export default function HrDashboard() {
  const { me } = useAuth();
  const [range, setRange] = useState(6);
  const q = useQuery({ queryKey: ["overview_dashboard"], queryFn: () => rpc<DD>("overview_dashboard") });
  const h = useHrActions();
  const trend = useHeadcountTrend(range);

  if (q.isLoading || h.isLoading) return <Spinner />;
  if (q.error || h.error) return <ErrorNote error={q.error ?? h.error} />;
  const d = q.data!, a = h.data!, p = d.people, rc = a.recruitment;

  const deptRaw = d.by_department.map((x) => ({ label: x.department, value: Number(x.count) }));
  const dept = deptRaw.length > 6 ? [...deptRaw.slice(0, 5), { label: "Others", value: deptRaw.slice(5).reduce((s, x) => s + x.value, 0) }] : deptRaw;
  const deptTotal = dept.reduce((s, x) => s + x.value, 0);

  const at = d.attendance_today;
  const atParts = [{ label: "Present", value: at.present }, { label: "Absent", value: at.not_checked_in }, { label: "On Leave", value: at.on_leave }, { label: "Half Day", value: at.half_day }];
  const atColors = ["#22c55e", "#ef4444", "#fb923c", "#a855f7"];
  const presentPct = at.expected ? Math.round(((at.present + at.half_day) / at.expected) * 100) : 0;

  const actions = [
    { label: "Leave Requests", n: a.leave_pending, to: "/leave?tab=all", icon: CalendarDays, tone: "orange" as Tone },
    { label: "Onboarding Tasks", n: a.onboarding_tasks, to: "/onboarding", icon: UserPlus, tone: "purple" as Tone },
    { label: "Document Verification", n: a.documents_to_verify, to: "/documents?tab=employee", icon: FileText, tone: "blue" as Tone },
    { label: "Appraisal Reviews", n: a.appraisal_reviews, to: "/kra?tab=cycle", icon: Target, tone: "green" as Tone },
    { label: "Exit Clearance", n: a.exit_clearance, to: "/exits?tab=clearance", icon: ExitIcon, tone: "red" as Tone },
  ];

  const leave = [
    { label: "Total Leaves", value: d.leave_month.total, icon: CalendarDays, tone: "blue" as Tone },
    { label: "Approved", value: d.leave_month.approved, icon: CheckCircle2, tone: "green" as Tone },
    { label: "Pending", value: d.leave_month.pending, icon: Clock, tone: "orange" as Tone },
    { label: "Rejected", value: d.leave_month.rejected, icon: XCircle, tone: "red" as Tone },
  ];

  const pipeline = [
    { label: "Applications", value: rc.applications, icon: UserRound, tone: "purple" as Tone, tab: "applications" },
    { label: "Shortlisted", value: rc.shortlisted, icon: ClipboardList, tone: "blue" as Tone, tab: "applications" },
    { label: "Interview", value: rc.interview, icon: Users, tone: "orange" as Tone, tab: "interview" },
    { label: "Offer", value: rc.offer, icon: CheckCircle2, tone: "green" as Tone, tab: "applications" },
  ];

  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good Morning" : hour < 17 ? "Good Afternoon" : "Good Evening";
  const upSub = (u: DD["upcoming"][number]) => (u.kind === "holiday" ? "Office closed" : u.kind === "compliance" ? "Compliance due" : "Probation review");
  const upTo = { holiday: "/policies?tab=holidays", compliance: "/compliance", probation: "/onboarding?tab=probation" } as const;

  return (
    <div className="space-y-5">
      <header className="flex items-center gap-4 xl:gap-6">
        <div className="min-w-0 shrink">
          <h1 className="text-[28px] font-bold leading-tight text-ink">{greet}, {me?.first_name ?? "HR"} <span aria-hidden>👋</span></h1>
          <p className="text-muted">Here's your HR overview, people updates and pending actions.</p>
        </div>
        <div className="flex min-w-[220px] flex-1 justify-center"><SearchBox /></div>
        <TopBar a={a} />
      </header>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <Tile tone="purple" to="/employees" icon={<Users className="h-6 w-6" />} label="Total Employees" value={p.headcount} foot={<Change now={p.headcount} prev={p.headcount_prev} suffix="vs last month" />} />
        <Tile tone="green" to="/onboarding" icon={<UserPlus className="h-6 w-6" />} label="New Joiners (MTD)" value={p.joiners_mtd} foot={<Change now={p.joiners_mtd} prev={p.joiners_prev} />} />
        <Tile tone="blue" to="/exits" icon={<ExitIcon className="h-6 w-6" />} label="Exits (MTD)" value={p.exits_mtd} foot={<Change now={p.exits_mtd} prev={p.exits_prev} />} />
        <Tile tone="orange" to="/leave?tab=all" icon={<CalendarDays className="h-6 w-6" />} label="Leave Requests" value={a.leave_pending} foot={<span className="inline-flex rounded-md bg-[#fde7c4] px-2 py-0.5 text-xs font-semibold text-[#8a5300]">Pending</span>} />
        <Tile tone="pink" to="/recruitment" icon={<UserRound className="h-6 w-6" />} label="Open Positions" value={rc.open_positions} foot={<span className="text-xs text-muted">Active Recruitment</span>} />
      </div>

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        <Box title="Employee Headcount Trend" action={
          <select aria-label="Range" value={range} onChange={(e) => setRange(Number(e.target.value))} className="h-8 shrink-0 rounded-md border border-line-strong bg-white px-1.5 text-xs">
            <option value={3}>Last 3 Months</option><option value={6}>Last 6 Months</option><option value={12}>Last 12 Months</option>
          </select>}>
          {trend ? <Trend points={trend} /> : <Spinner />}
          {trend && <details className="mt-1 text-sm"><summary className="min-h-11 cursor-pointer font-semibold text-primary">Table view</summary>
            <table className="tbl"><thead><tr><th>Month</th><th>Headcount</th></tr></thead><tbody>{trend.map((t) => <tr key={t.month}><td>{t.month}</td><td>{t.value}</td></tr>)}</tbody></table>
          </details>}
        </Box>

        <Box title="Department-wise Headcount">
          <div className="flex flex-col items-center gap-5 sm:flex-row">
            <Donut parts={dept} colors={DEPT_COLORS} center={p.headcount} sub="Employees" />
            <ul className="w-full min-w-0 space-y-2.5 text-sm">
              {dept.map((x, i) => (
                <li key={x.label} className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: DEPT_COLORS[i] }} aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-ink">{x.label}</span>
                  <span className="whitespace-nowrap font-semibold tabular-nums text-ink">{deptTotal ? Math.round((x.value / deptTotal) * 100) : 0}% <span className="font-normal text-muted">({x.value})</span></span>
                </li>
              ))}
            </ul>
          </div>
        </Box>

        <Box title="Pending HR Actions" action={<ViewAll to="/approvals" />} className="md:col-span-2 xl:col-span-1">
          <ul className="divide-y divide-line">
            {actions.map(({ label, n, to, icon: Icon, tone }) => (
              <li key={label}>
                <Link to={to} className="flex min-h-12 items-center gap-3 py-1.5 hover:text-primary">
                  <span className={`flex h-9 w-9 items-center justify-center rounded-md ${TONES[tone].icon}`} aria-hidden><Icon className="h-4 w-4" /></span>
                  <span className="flex-1 font-medium text-ink">{label}</span>
                  <span className={`min-w-9 rounded-md px-2 py-0.5 text-center text-sm font-bold tabular-nums ${TONES[tone].icon}`}>{n}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Box>
      </div>

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1.075fr)_minmax(0,1.075fr)]">
        <Box title="Attendance Overview (Today)">
          <div className="flex flex-col items-center gap-5 sm:flex-row">
            <Donut parts={atParts} colors={atColors} center={`${presentPct}%`} sub="Present" />
            <ul className="w-full space-y-2.5 text-sm">
              {atParts.map((x, i) => (
                <li key={x.label} className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: atColors[i] }} aria-hidden />
                  <span className="flex-1 text-ink">{x.label}</span><span className="font-bold tabular-nums text-ink">{x.value}</span>
                </li>
              ))}
            </ul>
          </div>
        </Box>

        <Box title="Leave Summary (This Month)">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {leave.map(({ label, value, icon: Icon, tone }) => (
              <Link key={label} to="/leave?tab=all" className={`flex flex-col items-center rounded-lg p-3 text-center ${TONES[tone].tile}`}>
                <span className={`mb-2 flex h-9 w-9 items-center justify-center rounded-md ${TONES[tone].icon}`} aria-hidden><Icon className="h-5 w-5" /></span>
                <span className="text-2xl font-bold tabular-nums text-ink">{value}</span>
                <span className="text-xs text-ink">{label}</span>
              </Link>
            ))}
          </div>
        </Box>

        <Box title="Recruitment Pipeline" action={<ViewAll to="/recruitment" />} className="md:col-span-2 xl:col-span-1">
          <ol className="grid grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr] items-center gap-0.5" aria-label="Recruitment pipeline">
            {pipeline.map(({ label, value, icon: Icon, tone, tab }, i) => [
              <li key={label} className="min-w-0">
                <Link to={`/recruitment?tab=${tab}`} className={`flex h-[116px] flex-col items-center justify-center rounded-lg px-1 text-center transition-shadow hover:shadow-card ${TONES[tone].tile}`}>
                  <span className={`mb-1.5 flex h-8 w-8 items-center justify-center rounded-md ${TONES[tone].icon}`} aria-hidden><Icon className="h-4 w-4" /></span>
                  <span className="text-xl font-bold leading-tight tabular-nums text-ink">{value}</span>
                  <span className="text-[11px] leading-tight text-ink">{label}</span>
                </Link>
              </li>,
              i < pipeline.length - 1 ? <li key={`${label}-arrow`} aria-hidden className="flex justify-center"><ArrowRight className="h-3.5 w-3.5 text-primary/60" /></li> : null,
            ])}
          </ol>
        </Box>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Box title="Recent HR Activities" action={<ViewAll to="/audit" />}>
          {d.activity.length ? (
            <ul className="space-y-3">
              {d.activity.map((x) => {
                const Icon = ICON[x.table_name] ?? FileText;
                return (
                  <li key={x.id} className="flex items-center gap-3 text-sm">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-surface text-primary" aria-hidden><Icon className="h-4 w-4" /></span>
                    <span className="min-w-0 flex-1 text-ink">{sentence(x)}</span>
                    <span className="whitespace-nowrap text-xs text-muted">{formatDistanceToNowStrict(new Date(x.created_at), { addSuffix: true })}</span>
                  </li>
                );
              })}
            </ul>
          ) : <p className="py-6 text-center text-sm text-muted">No activity yet.</p>}
        </Box>

        <Box title="Upcoming & Important">
          {d.upcoming.length ? (
            <ul className="divide-y divide-line">
              {[...d.upcoming].sort((x, y) => x.date.localeCompare(y.date)).slice(0, 5).map((u) => {
                const dt = new Date(`${u.date}T00:00`);
                return (
                  <li key={u.kind + u.date + u.title}>
                    <Link to={upTo[u.kind]} className="flex items-center gap-4 py-2.5 hover:text-primary">
                      <span className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-md bg-surface leading-none" aria-hidden>
                        <span className="text-[11px] font-bold uppercase text-primary">{MONTHS[dt.getMonth()].slice(0, 3)}</span>
                        <span className="text-lg font-bold text-ink">{dt.getDate()}</span>
                      </span>
                      <span className="min-w-0 flex-1"><span className="block font-semibold text-ink">{u.title}</span><span className="block text-xs text-muted">{upSub(u)}</span></span>
                      <span className="whitespace-nowrap text-sm text-ink">{fmtDate(u.date, "EEE, dd MMM")}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : <p className="py-6 text-center text-sm text-muted">Nothing in the next 30 days.</p>}
        </Box>
      </div>
    </div>
  );
}
