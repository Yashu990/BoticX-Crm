import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Cake, CheckSquare, Clock, Home, Megaphone, PartyPopper, Users } from "lucide-react";
import { rpc } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { fmtDate } from "../lib/format";
import { Card, Empty, ErrorNote, PageHeader, Spinner, Stat } from "../components/ui";
import { CheckInCard } from "./Attendance";
import DirectorDashboard from "./DirectorDashboard";
import HrDashboard from "./HrDashboard";

interface Summary {
  today: string;
  employee: { id: string; name: string; emp_code: string; on_probation: boolean; probation_end_date: string | null } | null;
  headcount: number;
  present_today: number | null;
  on_leave_today: { employee_id: string; name: string; is_half_day: boolean }[];
  birthdays_this_month: { employee_id: string; name: string; day: number }[];
  upcoming_holidays: { date: string; name: string; is_optional: boolean }[];
  announcements: { id: string; title: string; body: string; is_pinned: boolean; publish_at: string }[];
  pending_approvals: { leave: number; expenses: number; comp_off: number; regularizations: number };
  my_wfh_used_this_month: number;
  my_late_marks_this_month: number;
  my_leave_balances: { leave_type_id: string; code: string; name: string; allocated: number; used: number; available: number }[];
  my_comp_off_available: number;
  my_pending_policy_acks: number;
}

export function useSummary() {
  return useQuery({ queryKey: ["dashboard_summary"], queryFn: () => rpc<Summary>("dashboard_summary") });
}

export default function Dashboard() {
  const { me, is, isHr } = useAuth();
  const q = useSummary();
  if (is("super_admin")) return <DirectorDashboard />;
  if (is("hr")) return <HrDashboard />;
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorNote error={q.error} />;
  const s = q.data!;
  const pending = s.pending_approvals;
  const totalPending = pending.leave + pending.expenses + pending.comp_off + pending.regularizations;
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  return (
    <div>
      <PageHeader title={`${greet}${me ? `, ${me.first_name}` : ""}`} subtitle={fmtDate(s.today, "EEEE, dd MMMM yyyy")} />

      {s.employee?.on_probation && (
        <div className="mb-5 rounded-lg bg-surface p-4 text-sm text-accent shadow-elevated">
          You are on probation until <b>{fmtDate(s.employee.probation_end_date)}</b>. Earned Leave unlocks after confirmation.
        </div>
      )}
      {s.my_pending_policy_acks > 0 && (
        <Link to="/policies" className="mb-5 block rounded-lg bg-amber-50 p-4 text-sm text-amber-800 hover:bg-amber-100">
          You have <b>{s.my_pending_policy_acks}</b> polic{s.my_pending_policy_acks === 1 ? "y" : "ies"} to read and acknowledge →
        </Link>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-1">{me && <CheckInCard />}</div>
        <div className="grid grid-cols-2 gap-5 lg:col-span-2 lg:grid-cols-4">
          <Stat label="Headcount" value={s.headcount} icon={<Users className="h-4 w-4" />} />
          {isHr && <Stat label="Present today" value={s.present_today ?? 0} icon={<Clock className="h-4 w-4" />} />}
          <Stat label="WFH this month" value={s.my_wfh_used_this_month} hint="Limit 4 days" icon={<Home className="h-4 w-4" />} />
          <Stat label="Late marks" value={s.my_late_marks_this_month} hint="3 late = ½ day LOP" icon={<Clock className="h-4 w-4" />} />
          {is("super_admin", "hr", "manager", "accounts") && (
            <Link to="/approvals" className="contents"><Stat label="Pending approvals" value={totalPending} hint={`${pending.leave} leave · ${pending.expenses} claims · ${pending.regularizations} attendance · ${pending.comp_off} comp off`} icon={<CheckSquare className="h-4 w-4" />} /></Link>
          )}
          {!isHr && <Stat label="Comp off" value={s.my_comp_off_available} hint="Days available" icon={<CalendarDays className="h-4 w-4" />} />}
        </div>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card title="My leave balance" action={<Link to="/leave" className="text-sm font-semibold text-primary hover:underline">Apply leave</Link>} className="lg:col-span-2">
          {s.my_leave_balances.length ? (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {s.my_leave_balances.map((b) => (
                <div key={b.leave_type_id} className="rounded-md bg-surface p-3">
                  <div className="text-xs font-semibold text-subtle">{b.name}</div>
                  <div className="mt-1 text-2xl font-bold text-primary">{Number(b.available)}</div>
                  <div className="text-xs text-subtle">of {Number(b.allocated)} · used {Number(b.used)}</div>
                </div>
              ))}
            </div>
          ) : <Empty title="No balances yet" hint="HR allocates leave at the start of the year." />}
        </Card>

        <Card title={<span className="flex items-center gap-2"><PartyPopper className="h-4 w-4" /> Upcoming holidays</span>}>
          {s.upcoming_holidays.length ? (
            <ul className="space-y-2">
              {s.upcoming_holidays.map((h) => (
                <li key={h.date + h.name} className="flex items-center justify-between gap-2">
                  <span>{h.name}{h.is_optional && <span className="ml-1 text-xs text-subtle">(optional)</span>}</span>
                  <span className="whitespace-nowrap text-sm text-subtle">{fmtDate(h.date, "EEE, dd MMM")}</span>
                </li>
              ))}
            </ul>
          ) : <Empty title="No holidays coming up" />}
        </Card>

        <Card title={<span className="flex items-center gap-2"><Megaphone className="h-4 w-4" /> Announcements</span>} className="lg:col-span-2">
          {s.announcements.length ? (
            <ul className="divide-y divide-line">
              {s.announcements.map((a) => (
                <li key={a.id} className="py-3 first:pt-0">
                  <div className="flex items-center gap-2 font-semibold">{a.is_pinned && <span className="rounded-full bg-primary px-2 text-[10px] uppercase text-white">Pinned</span>}{a.title}</div>
                  <p className="mt-1 whitespace-pre-line text-sm text-muted">{a.body}</p>
                  <div className="mt-1 text-xs text-subtle">{fmtDate(a.publish_at)}</div>
                </li>
              ))}
            </ul>
          ) : <Empty title="No announcements" />}
        </Card>

        <div className="space-y-5">
          <Card title="On leave today">
            {s.on_leave_today.length ? (
              <ul className="space-y-1">{s.on_leave_today.map((l) => <li key={l.employee_id}>{l.name}{l.is_half_day && <span className="text-xs text-subtle"> (half day)</span>}</li>)}</ul>
            ) : <p className="text-sm text-subtle">Everyone's in.</p>}
          </Card>
          <Card title={<span className="flex items-center gap-2"><Cake className="h-4 w-4" /> Birthdays this month</span>}>
            {s.birthdays_this_month.length ? (
              <ul className="space-y-1">{s.birthdays_this_month.map((b) => <li key={b.employee_id} className="flex justify-between"><span>{b.name}</span><span className="text-sm text-subtle">{b.day}</span></li>)}</ul>
            ) : <p className="text-sm text-subtle">No birthdays this month.</p>}
          </Card>
        </div>
      </div>
    </div>
  );
}
