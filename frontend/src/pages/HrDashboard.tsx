import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { formatDistanceToNowStrict } from "date-fns";
import {
  Banknote, CalendarClock, CalendarDays, ClipboardCheck, ClipboardList, FileCheck2, FileText, Gift, Gavel, LogOut as ExitIcon,
  Target, UserPlus, UserRoundCheck, Users,
} from "lucide-react";
import { rpc } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { fmtDate, MONTHS } from "../lib/format";
import { Button, Card, Empty, ErrorNote, Spinner } from "../components/ui";
import { CheckInCard } from "./Attendance";
import { Delta, Donut, ICON, Kpi, Legend, SERIES, TrendLine, sentence, type DD } from "./DirectorDashboard";

export interface HrActions {
  leave_pending: number; corrections_pending: number; onboarding_tasks: number; documents_to_verify: number;
  appraisal_reviews: number; exit_clearance: number; probation_due: number; disciplinary_open: number;
  payroll_inputs_due: boolean; payroll_inputs_month: string;
  onboarding: { not_started: number; in_progress: number; completed: number; on_probation: number; confirmed: number };
}

export default function HrDashboard() {
  const { me } = useAuth();
  const q = useQuery({ queryKey: ["overview_dashboard"], queryFn: () => rpc<DD>("overview_dashboard") });
  const h = useQuery({ queryKey: ["hr_actions"], queryFn: () => rpc<HrActions>("hr_actions") });

  if (q.isLoading || h.isLoading) return <Spinner />;
  if (q.error || h.error) return <ErrorNote error={q.error ?? h.error} />;
  const d = q.data!, a = h.data!, p = d.people;
  const inputsMonth = new Date(a.payroll_inputs_month);

  const actions = [
    { label: "Leave applications", sub: "Waiting for a decision", n: a.leave_pending, to: "/approvals", icon: CalendarDays },
    { label: "Attendance corrections", sub: "Missed punches to check", n: a.corrections_pending, to: "/approvals", icon: CalendarClock },
    { label: "Payroll inputs", sub: `${MONTHS[inputsMonth.getMonth()]} ${inputsMonth.getFullYear()} · not sent to Accounts`, n: a.payroll_inputs_due ? 1 : 0, to: "/payroll-inputs", icon: Banknote },
    { label: "Onboarding tasks", sub: "Joining checklist items for HR", n: a.onboarding_tasks, to: "/onboarding", icon: ClipboardCheck },
    { label: "Documents to verify", sub: "Uploaded, not yet verified", n: a.documents_to_verify, to: "/documents", icon: FileCheck2 },
    { label: "Appraisal reviews", sub: "Manager-reviewed or approved", n: a.appraisal_reviews, to: "/kra", icon: Target },
    { label: "Exit clearances", sub: "Exit checklists still open", n: a.exit_clearance, to: "/exits", icon: ExitIcon },
    { label: "Probation ending", sub: "Within 30 days", n: a.probation_due, to: "/onboarding", icon: UserRoundCheck },
    { label: "Open disciplinary cases", sub: "Warnings and notices not closed", n: a.disciplinary_open, to: "/disciplinary", icon: Gavel },
  ];
  const open = actions.filter((x) => x.n > 0);
  const totalOpen = open.reduce((s, x) => s + x.n, 0);

  const deptRaw = d.by_department;
  const dept = deptRaw.length > 6
    ? [...deptRaw.slice(0, 5).map((x) => ({ label: x.department, value: Number(x.count) })), { label: "Others", value: deptRaw.slice(5).reduce((s, x) => s + Number(x.count), 0) }]
    : deptRaw.map((x) => ({ label: x.department, value: Number(x.count) }));

  const at = d.attendance_today;
  const atParts = [{ label: "Present", value: at.present }, { label: "Half day", value: at.half_day }, { label: "On leave", value: at.on_leave }, { label: "Not checked in", value: at.not_checked_in }];
  const presentPct = at.expected ? Math.round(((at.present + at.half_day) / at.expected) * 100) : 0;

  const ob = a.onboarding;
  const stages = [
    { label: "Checklist not started", value: ob.not_started }, { label: "Checklist in progress", value: ob.in_progress },
    { label: "Checklist done · on probation", value: ob.completed }, { label: "Confirmed (last 90 days)", value: ob.confirmed },
  ];
  const stageMax = Math.max(1, ...stages.map((s) => s.value));

  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const upIcon = { holiday: Gift, compliance: ClipboardList, probation: UserRoundCheck } as const;
  const upTo = { holiday: "/settings", compliance: "/compliance", probation: "/onboarding" } as const;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-bold leading-tight text-ink">{greet}{me ? `, ${me.first_name}` : ""}</h1>
          <p className="text-muted">Here's what's happening with your people on {fmtDate(d.today, "EEEE, dd MMMM yyyy")}.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/employees"><Button><UserPlus className="h-4 w-4" /> Add employee</Button></Link>
          <Link to="/payroll-inputs"><Button variant="secondary"><Banknote className="h-4 w-4" /> Payroll inputs</Button></Link>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi to="/employees" icon={<Users className="h-5 w-5" />} label="Total employees" value={p.headcount} foot={<Delta now={p.headcount} prev={p.headcount_prev} />} />
        <Kpi to="/onboarding" icon={<UserPlus className="h-5 w-5" />} label="New joiners (MTD)" value={p.joiners_mtd} foot={<Delta now={p.joiners_mtd} prev={p.joiners_prev} />} />
        <Kpi to="/exits" icon={<ExitIcon className="h-5 w-5" />} label="Exits (MTD)" value={p.exits_mtd} foot={p.on_notice ? <span className="text-xs text-subtle">{p.on_notice} on notice</span> : <Delta now={p.exits_mtd} prev={p.exits_prev} goodWhenUp={false} />} />
        <Kpi to="/approvals" icon={<CalendarDays className="h-5 w-5" />} label="Leave requests" value={a.leave_pending} foot={<span className="inline-flex rounded-full bg-amber-50 px-2 text-xs font-semibold text-amber-800">Pending</span>} />
        <Kpi to="/onboarding" icon={<UserRoundCheck className="h-5 w-5" />} label="On probation" value={p.on_probation} foot={<span className="text-xs text-subtle">{a.probation_due} ending in 30 days</span>} />
      </div>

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
              <Legend parts={dept} total={dept.reduce((s, x) => s + x.value, 0)} />
            </div>
          ) : <Empty title="No employees yet" />}
        </Card>

        <Card title={`Pending HR actions (${totalOpen})`}>
          {open.length ? (
            <ul className="space-y-3">
              {open.slice(0, 6).map(({ label, sub, n, to, icon: Icon }) => (
                <li key={label} className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-surface text-primary" aria-hidden><Icon className="h-5 w-5" /></span>
                  <div className="min-w-0 flex-1"><div className="font-semibold text-ink">{label} <span className="text-subtle">({n})</span></div><div className="truncate text-xs text-subtle">{sub}</div></div>
                  <Link to={to}><Button variant="secondary">Open</Button></Link>
                </li>
              ))}
            </ul>
          ) : <Empty title="All caught up" hint="No HR task is waiting." />}
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Card title="Attendance overview (today)" action={<Link to="/attendance" className="text-sm font-semibold text-primary hover:underline">Company attendance</Link>}>
          {at.expected ? (
            <div className="flex flex-col items-center gap-4 sm:flex-row">
              <Donut parts={atParts} center={`${presentPct}%`} sub="Present" />
              <Legend parts={atParts} total={0} />
            </div>
          ) : <Empty title="Not a working day" hint="Nobody is expected in today." />}
          {at.expected > 0 && <p className="mt-3 text-xs text-subtle">{at.expected} expected today · {at.wfh} working from home · {at.late} late</p>}
        </Card>

        <Card title={`Leave summary (${MONTHS[new Date(d.today).getMonth()]})`} action={<Link to="/leave" className="text-sm font-semibold text-primary hover:underline">All leave</Link>}>
          <div className="grid grid-cols-2 gap-3">
            {[["Total requests", d.leave_month.total], ["Approved", d.leave_month.approved], ["Pending", d.leave_month.pending], ["Rejected", d.leave_month.rejected]].map(([k, v]) => (
              <Link key={k} to="/leave" className="rounded-md bg-surface p-4 text-center transition-colors hover:bg-primary/10">
                <div className="text-2xl font-bold text-ink tabular-nums">{v}</div>
                <div className="text-sm text-muted">{k}</div>
              </Link>
            ))}
          </div>
          <p className="mt-3 text-xs text-subtle">{Number(d.leave_month.days_approved)} leave days approved this month</p>
        </Card>

        <Card title="Onboarding pipeline" action={<Link to="/onboarding" className="text-sm font-semibold text-primary hover:underline">Open</Link>}>
          {stages.every((s) => !s.value) ? <Empty title="No one is onboarding" hint="New joiners appear here until they are confirmed." /> : <ul className="space-y-3" aria-label="Onboarding pipeline">
            {stages.map((s, i) => (
              <li key={s.label} className="text-sm" title={`${s.label}: ${s.value}`}>
                <div className="mb-1 flex justify-between"><span className="text-muted">{s.label}</span><span className="font-semibold tabular-nums text-ink">{s.value}</span></div>
                <div className="h-2.5 rounded-full bg-surface"><div className="h-2.5 rounded-full" style={{ width: `${(s.value / stageMax) * 100}%`, minWidth: s.value ? 6 : 0, background: SERIES[i] }} /></div>
              </li>
            ))}
          </ul>}
          <p className="mt-3 text-xs text-subtle">Unconfirmed employees and anyone who joined or was confirmed in the last 90 days; each person is in one stage.</p>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Card title="Recent HR activities">
          {d.activity.length ? (
            <ul className="space-y-3">
              {d.activity.map((x) => {
                const Icon = ICON[x.table_name] ?? FileText;
                return (
                  <li key={x.id} className="flex items-center gap-3 text-sm">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-surface text-primary" aria-hidden><Icon className="h-4 w-4" /></span>
                    <span className="min-w-0 flex-1 text-ink">{sentence(x)}</span>
                    <span className="whitespace-nowrap text-xs text-subtle">{formatDistanceToNowStrict(new Date(x.created_at), { addSuffix: true })}</span>
                  </li>
                );
              })}
            </ul>
          ) : <Empty title="No activity yet" />}
        </Card>

        <Card title="Upcoming & important">
          {d.upcoming.length ? (
            <ul className="space-y-3">
              {[...d.upcoming].sort((x, y) => x.date.localeCompare(y.date)).slice(0, 6).map((u) => {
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

        <CheckInCard />
      </div>
    </div>
  );
}
