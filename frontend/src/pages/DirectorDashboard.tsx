import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { formatDistanceToNowStrict } from "date-fns";
import {
  ArrowDownRight, ArrowUpRight, Banknote, CalendarDays, CalendarClock, CheckSquare, ClipboardList, FileText, Gift,
  HandCoins, LogOut as ExitIcon, Receipt, Target, TrendingUp, UserPlus, UserRoundCheck, Users,
} from "lucide-react";
import { rpc, supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { fmtDate, fmtMoney, MONTHS } from "../lib/format";
import { Button, Card, Empty, ErrorNote, Spinner } from "../components/ui";
import { useSummary } from "./Dashboard";

/* Validated categorical palette, used in fixed order (never cycled). */
export const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];

export interface DD {
  today: string;
  people: { headcount: number; headcount_prev: number; joiners_mtd: number; joiners_prev: number; exits_mtd: number; exits_prev: number; on_notice: number; on_probation: number };
  trend: { month_start: string; label: string; headcount: number }[];
  by_department: { department: string; count: number }[];
  attendance_today: { expected: number; present: number; half_day: number; on_leave: number; wfh: number; late: number; not_checked_in: number };
  leave_month: { total: number; approved: number; pending: number; rejected: number; days_approved: number };
  payroll: null | { month: number; year: number; status: string; awaiting_approval: boolean; employees: number; gross: number; deductions: number; reimbursements: number; net: number; employer_cost: number; avg_gross: number; payment_date: string | null };
  upcoming: { date: string; title: string; kind: "holiday" | "compliance" | "probation" }[];
  activity: { id: number; created_at: string; action: string; table_name: string; status: string | null; actor_name: string | null; subject_name: string | null; detail: string | null }[];
}

/* ---------- small building blocks ---------- */

export function Delta({ now, prev, goodWhenUp = true }: { now: number; prev: number; goodWhenUp?: boolean }) {
  if (!prev && !now) return <span className="text-xs text-subtle">No change</span>;
  if (!prev) return <span className="text-xs text-subtle">New this month</span>;
  const pct = ((now - prev) / prev) * 100;
  if (Math.abs(pct) < 0.05) return <span className="text-xs text-subtle">Same as last month</span>;
  const up = pct > 0;
  const good = up === goodWhenUp;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${good ? "text-green-700" : "text-red-600"}`}>
      <Icon className="h-3.5 w-3.5" aria-hidden />{up ? "+" : ""}{pct.toFixed(1)}%<span className="ml-1 font-normal text-subtle">vs last month</span>
    </span>
  );
}

export function Kpi({ icon, label, value, foot, to }: { icon: ReactNode; label: string; value: ReactNode; foot: ReactNode; to?: string }) {
  const body = (
    <div className="flex h-full items-start gap-3 rounded-lg bg-white p-4 shadow-card transition-shadow duration-200 ease-brand hover:shadow-elevated">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-surface text-primary" aria-hidden>{icon}</span>
      <div className="min-w-0">
        <div className="text-sm font-medium text-muted">{label}</div>
        <div className="text-[28px] font-bold leading-tight text-ink tabular-nums">{value}</div>
        <div className="mt-0.5">{foot}</div>
      </div>
    </div>
  );
  return to ? <Link to={to} className="block focus-visible:outline-2">{body}</Link> : body;
}

/** Donut with a 2px surface gap between segments, legend carries the values (identity never colour-alone). */
export function Donut({ parts, center, sub }: { parts: { label: string; value: number }[]; center: ReactNode; sub: string }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const r = 42, c = 2 * Math.PI * r, gap = parts.filter((p) => p.value).length > 1 ? 2 : 0;
  let offset = 0;
  return (
    <div className="relative h-36 w-36 shrink-0">
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(", ")}>
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--color-line-strong, #e7e2ea)" strokeWidth="12" />
        {total > 0 && parts.map((p, i) => {
          const len = (p.value / total) * c;
          const el = p.value ? (
            <circle key={p.label} cx="50" cy="50" r={r} fill="none" stroke={SERIES[i % SERIES.length]} strokeWidth="12"
              strokeDasharray={`${Math.max(len - gap, 0.5)} ${c}`} strokeDashoffset={-offset}>
              <title>{`${p.label}: ${p.value} (${Math.round((p.value / total) * 100)}%)`}</title>
            </circle>
          ) : null;
          offset += len;
          return el;
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <div className="text-2xl font-bold text-ink tabular-nums">{center}</div>
        <div className="text-xs text-subtle">{sub}</div>
      </div>
    </div>
  );
}

export function Legend({ parts, total }: { parts: { label: string; value: number }[]; total: number }) {
  return (
    <ul className="w-full min-w-0 space-y-2 text-sm">
      {parts.map((p, i) => (
        <li key={p.label} className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: SERIES[i % SERIES.length] }} aria-hidden />
          <span className="min-w-0 flex-1 truncate text-muted">{p.label}</span>
          <span className="whitespace-nowrap font-semibold tabular-nums text-ink">{p.value}{total > 0 && <span className="ml-1.5 text-xs font-normal text-subtle">{Math.round((p.value / total) * 100)}%</span>}</span>
        </li>
      ))}
    </ul>
  );
}

/** Single-series line: brand purple, 2px line, 8px markers, hover tooltip on every point, last value labelled. */
export function TrendLine({ points }: { points: { label: string; value: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 360, H = 210, L = 30, R = 14, T = 26, B = 26;
  const vals = points.map((p) => p.value);
  const min = Math.min(...vals), max = Math.max(...vals);
  const step = Math.max(1, Math.ceil((max - min) / 3 || max / 6 || 1));
  const lo = Math.max(0, Math.floor(min / step) * step - step), hi = lo + step * 4;
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(points.length - 1, 1);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const ticks = Array.from({ length: 5 }, (_, i) => lo + step * i);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.value)}`).join(" ");
  const area = `${line} L${x(points.length - 1)},${H - B} L${x(0)},${H - B} Z`;
  const shown = hover ?? points.length - 1;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={points.map((p) => `${p.label} ${p.value}`).join(", ")} onMouseLeave={() => setHover(null)}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#f0ecf2" />
          <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#5d5761">{t}</text>
        </g>
      ))}
      <path d={area} fill="#730394" opacity="0.08" />
      <path d={line} fill="none" stroke="#730394" strokeWidth="2" strokeLinejoin="round" />
      {hover != null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="#730394" strokeOpacity="0.3" strokeDasharray="3 3" />}
      {points.map((p, i) => (
        <g key={p.label + i}>
          <text x={x(i)} y={H - 6} textAnchor="middle" fontSize="11" fill="#5d5761">{p.label}</text>
          <circle cx={x(i)} cy={y(p.value)} r="4" fill="#fff" stroke="#730394" strokeWidth="2" />
          <rect x={x(i) - 28} y={T} width="56" height={H - T - B} fill="transparent" onMouseEnter={() => setHover(i)}>
            <title>{`${p.label}: ${p.value} employees`}</title>
          </rect>
        </g>
      ))}
      <g transform={`translate(${Math.min(Math.max(x(shown), L + 18), W - R - 18)}, ${y(points[shown].value) - 14})`} pointerEvents="none">
        <rect x="-18" y="-15" width="36" height="20" rx="6" fill="#730394" />
        <text y="0" textAnchor="middle" fontSize="12" fontWeight="700" fill="#fff">{points[shown].value}</text>
      </g>
    </svg>
  );
}

/* ---------- activity sentences ---------- */
const NOUN: Record<string, string> = {
  leave_requests: "leave request", expense_claims: "reimbursement claim", payroll_runs: "payroll", employees: "employee record",
  employee_exits: "exit", kra_reviews: "KRA review", policy_documents: "policy", attendance_regularizations: "attendance correction",
  comp_off_credits: "comp off request",
};
export const ICON: Record<string, typeof Users> = {
  leave_requests: CalendarDays, expense_claims: Receipt, compensation_requests: HandCoins, payroll_runs: Banknote, employees: UserPlus,
  employee_exits: ExitIcon, kra_reviews: Target, policy_documents: FileText, attendance_regularizations: CalendarClock, comp_off_credits: CalendarDays,
};
export function sentence(a: DD["activity"][number]) {
  const who = a.actor_name ?? "Someone";
  const noun = a.table_name === "compensation_requests" ? (a.detail ?? "salary request").replace("_", " ") : NOUN[a.table_name] ?? a.table_name.replace(/_/g, " ");
  const forWhom = a.subject_name && a.subject_name !== a.actor_name ? ` for ${a.subject_name}` : "";
  if (a.table_name === "employees" && a.action === "INSERT") return `${who} added ${a.subject_name ?? "a new employee"}`;
  if (a.action === "INSERT") return `${who} submitted a ${noun}${forWhom}`;
  if (a.action === "DELETE") return `${who} deleted a ${noun}${forWhom}`;
  const verb: Record<string, string> = { approved: "approved", rejected: "rejected", paid: "marked paid", cancelled: "cancelled", closed: "closed", calculated: "calculated" };
  return a.status && verb[a.status] ? `${who} ${verb[a.status]} ${noun === "payroll" ? "the payroll" : `a ${noun}`}${forWhom}` : `${who} updated a ${noun}${forWhom}`;
}

/* ---------- page ---------- */
export default function DirectorDashboard() {
  const { me } = useAuth();
  const summary = useSummary();
  const q = useQuery({ queryKey: ["overview_dashboard"], queryFn: () => rpc<DD>("overview_dashboard") });
  const waiting = useQuery({
    queryKey: ["approvals", "director", "dashboard"],
    queryFn: async () => {
      const count = async (t: string, col: string, val: string) => (await supabase.from(t).select("id", { count: "exact", head: true }).eq(col, val)).count ?? 0;
      const [comp, kra, pol] = await Promise.all([count("compensation_requests", "status", "pending"), count("kra_reviews", "status", "hr_reviewed"), count("policy_documents", "status", "draft")]);
      return { comp, kra, pol };
    },
  });

  if (q.isLoading || summary.isLoading) return <Spinner />;
  if (q.error) return <ErrorNote error={q.error} />;
  const d = q.data!;
  const s = summary.data;
  const p = d.people;
  const pa = s?.pending_approvals;

  const approvals = [
    { label: "Payroll approval", sub: d.payroll ? `${MONTHS[d.payroll.month - 1]} ${d.payroll.year} · ${fmtMoney(d.payroll.net)}` : "", n: d.payroll?.awaiting_approval ? 1 : 0, to: "/payroll", icon: Banknote },
    { label: "Salary revisions & bonuses", sub: "Need your decision", n: waiting.data?.comp ?? 0, to: "/compensation", icon: TrendingUp },
    { label: "KRA reviews", sub: "HR-reviewed, ready to approve", n: waiting.data?.kra ?? 0, to: "/kra", icon: Target },
    { label: "Policies", sub: "Drafts awaiting approval", n: waiting.data?.pol ?? 0, to: "/policies", icon: FileText },
    { label: "Leave requests", sub: "Across the company", n: pa?.leave ?? 0, to: "/approvals", icon: CalendarDays },
    { label: "Reimbursement claims", sub: "Across the company", n: pa?.expenses ?? 0, to: "/approvals", icon: Receipt },
    { label: "Attendance corrections", sub: "Across the company", n: pa?.regularizations ?? 0, to: "/approvals", icon: CalendarClock },
  ];
  const totalWaiting = approvals.reduce((a, x) => a + x.n, 0);
  const openItems = approvals.filter((x) => x.n > 0);

  const deptRaw = d.by_department;
  const dept = deptRaw.length > 6
    ? [...deptRaw.slice(0, 5).map((x) => ({ label: x.department, value: Number(x.count) })), { label: "Others", value: deptRaw.slice(5).reduce((a, x) => a + Number(x.count), 0) }]
    : deptRaw.map((x) => ({ label: x.department, value: Number(x.count) }));

  const at = d.attendance_today;
  const atParts = [{ label: "Present", value: at.present }, { label: "Half day", value: at.half_day }, { label: "On leave", value: at.on_leave }, { label: "Not checked in", value: at.not_checked_in }];
  const presentPct = at.expected ? Math.round(((at.present + at.half_day) / at.expected) * 100) : 0;

  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const upIcon = { holiday: Gift, compliance: ClipboardList, probation: UserRoundCheck } as const;
  const upTo = { holiday: "/settings", compliance: "/compliance", probation: "/employees" } as const;

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-[28px] font-bold leading-tight text-ink">{greet}{me ? `, ${me.first_name}` : ""}</h1>
        <p className="text-muted">Here's the company overview for {fmtDate(d.today, "EEEE, dd MMMM yyyy")}.</p>
      </header>

      {/* KPI row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi to="/employees" icon={<Users className="h-5 w-5" />} label="Total employees" value={p.headcount} foot={<Delta now={p.headcount} prev={p.headcount_prev} />} />
        <Kpi to="/employees" icon={<UserPlus className="h-5 w-5" />} label="New joiners (MTD)" value={p.joiners_mtd} foot={<Delta now={p.joiners_mtd} prev={p.joiners_prev} />} />
        <Kpi to="/exits" icon={<ExitIcon className="h-5 w-5" />} label="Exits (MTD)" value={p.exits_mtd} foot={p.on_notice ? <span className="text-xs text-subtle">{p.on_notice} on notice</span> : <Delta now={p.exits_mtd} prev={p.exits_prev} goodWhenUp={false} />} />
        <Kpi to="/approvals" icon={<CalendarDays className="h-5 w-5" />} label="Leave requests" value={d.leave_month.pending} foot={<span className="inline-flex rounded-full bg-amber-50 px-2 text-xs font-semibold text-amber-800">Pending</span>} />
        <Kpi to="/approvals" icon={<CheckSquare className="h-5 w-5" />} label="Pending approvals" value={totalWaiting} foot={<span className="text-xs text-subtle">Across modules</span>} />
      </div>

      {/* Trend · departments · approvals */}
      <div className="grid gap-5 xl:grid-cols-3">
        <Card title="Employee headcount trend" action={<span className="text-xs text-subtle">Last 6 months</span>}>
          <TrendLine points={d.trend.map((t) => ({ label: t.label, value: Number(t.headcount) }))} />
          <details className="mt-1 text-sm"><summary className="min-h-11 cursor-pointer font-semibold text-primary">Table view</summary>
            <table className="tbl"><thead><tr><th>Month</th><th>Headcount</th></tr></thead><tbody>{d.trend.map((t) => <tr key={t.month_start}><td>{fmtDate(t.month_start, "MMM yyyy")}</td><td>{t.headcount}</td></tr>)}</tbody></table>
          </details>
        </Card>

        <Card title="Department-wise employees">
          {dept.length ? (
            <div className="flex flex-col items-center gap-4 sm:flex-row">
              <Donut parts={dept} center={p.headcount} sub="Employees" />
              <Legend parts={dept} total={dept.reduce((a, x) => a + x.value, 0)} />
            </div>
          ) : <Empty title="No employees yet" />}
        </Card>

        <Card title={`Pending approvals (${totalWaiting})`} action={<Link to="/approvals" className="text-sm font-semibold text-primary hover:underline">View all</Link>}>
          {openItems.length ? (
            <ul className="space-y-3">
              {openItems.slice(0, 5).map(({ label, sub, n, to, icon: Icon }) => (
                <li key={label} className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-surface text-primary" aria-hidden><Icon className="h-5 w-5" /></span>
                  <div className="min-w-0 flex-1"><div className="font-semibold text-ink">{label} <span className="text-subtle">({n})</span></div><div className="truncate text-xs text-subtle">{sub}</div></div>
                  <Link to={to}><Button variant="secondary">Review</Button></Link>
                </li>
              ))}
            </ul>
          ) : <Empty title="All caught up" hint="Nothing is waiting for your decision." />}
        </Card>
      </div>

      {/* Attendance · leave · payroll */}
      <div className="grid gap-5 xl:grid-cols-3">
        <Card title="Attendance overview (today)">
          {at.expected ? (
            <div className="flex flex-col items-center gap-4 sm:flex-row">
              <Donut parts={atParts} center={`${presentPct}%`} sub="Present" />
              <Legend parts={atParts} total={0} />
            </div>
          ) : <Empty title="Not a working day" hint="Nobody is expected in today." />}
          {at.expected > 0 && <p className="mt-3 text-xs text-subtle">{at.expected} expected today · {at.wfh} working from home · {at.late} late</p>}
        </Card>

        <Card title={`Leave summary (${MONTHS[new Date(d.today).getMonth()]})`}>
          <div className="grid grid-cols-2 gap-3">
            {[["Total requests", d.leave_month.total], ["Approved", d.leave_month.approved], ["Pending", d.leave_month.pending], ["Rejected", d.leave_month.rejected]].map(([k, v]) => (
              <Link key={k} to="/approvals" className="rounded-md bg-surface p-4 text-center transition-colors hover:bg-primary/10">
                <div className="text-2xl font-bold text-ink tabular-nums">{v}</div>
                <div className="text-sm text-muted">{k}</div>
              </Link>
            ))}
          </div>
          <p className="mt-3 text-xs text-subtle">{Number(d.leave_month.days_approved)} leave days approved this month</p>
        </Card>

        <Card title={d.payroll ? `Payroll overview (${MONTHS[d.payroll.month - 1]} ${d.payroll.year})` : "Payroll overview"} action={<Link to="/payroll" className="text-sm font-semibold text-primary hover:underline">Open</Link>}>
          {d.payroll ? (
            <div className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-center">
              <div className="rounded-md bg-surface p-4 text-center">
                <Banknote className="mx-auto h-5 w-5 text-primary" aria-hidden />
                <div className="mt-1 text-2xl font-bold text-ink tabular-nums">{fmtMoney(d.payroll.gross)}</div>
                <div className="text-sm text-muted">Total payroll</div>
                <div className="mt-1 text-xs font-semibold text-primary">{d.payroll.awaiting_approval ? "Awaiting your approval" : d.payroll.status === "paid" ? `Paid ${fmtDate(d.payroll.payment_date)}` : d.payroll.status === "approved" ? "Approved · not yet paid" : "Draft"}</div>
              </div>
              <dl className="space-y-1.5 text-sm">
                {[["Employees", d.payroll.employees], ["Avg. salary", fmtMoney(d.payroll.avg_gross)], ["Total deductions", fmtMoney(d.payroll.deductions)], ["Net payable", fmtMoney(d.payroll.net)], ["Employer cost", fmtMoney(d.payroll.employer_cost)]].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3"><dt className="text-muted">{k}</dt><dd className="font-semibold tabular-nums text-ink">{v}</dd></div>
                ))}
              </dl>
            </div>
          ) : <Empty title="No payroll run yet" hint="Accounts generates the monthly payroll and sends it to you for approval." />}
        </Card>
      </div>

      {/* Activity · upcoming */}
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Recent activities" action={<Link to="/audit" className="text-sm font-semibold text-primary hover:underline">View all</Link>}>
          {d.activity.length ? (
            <ul className="space-y-3">
              {d.activity.map((a) => {
                const Icon = ICON[a.table_name] ?? FileText;
                return (
                  <li key={a.id} className="flex items-center gap-3 text-sm">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-surface text-primary" aria-hidden><Icon className="h-4 w-4" /></span>
                    <span className="min-w-0 flex-1 text-ink">{sentence(a)}</span>
                    <span className="whitespace-nowrap text-xs text-subtle">{formatDistanceToNowStrict(new Date(a.created_at), { addSuffix: true })}</span>
                  </li>
                );
              })}
            </ul>
          ) : <Empty title="No activity yet" hint="Approvals, new employees and payroll steps will appear here." />}
        </Card>

        <Card title="Upcoming & important" action={<Link to="/compliance" className="text-sm font-semibold text-primary hover:underline">Compliance calendar</Link>}>
          {d.upcoming.length ? (
            <ul className="space-y-3">
              {[...d.upcoming].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6).map((u) => {
                const Icon = upIcon[u.kind];
                return (
                  <li key={u.kind + u.date + u.title}>
                    <Link to={upTo[u.kind]} className="flex items-center gap-3 text-sm hover:text-primary">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-surface text-primary" aria-hidden><Icon className="h-4 w-4" /></span>
                      <span className="min-w-0 flex-1 font-semibold text-ink">{u.title}</span>
                      <span className="whitespace-nowrap text-sm text-muted">{fmtDate(u.date, "EEE, dd MMM")}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : <Empty title="Nothing in the next 30 days" />}
        </Card>
      </div>
    </div>
  );
}
