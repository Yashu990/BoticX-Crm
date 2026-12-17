import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { LogIn, LogOut, Home } from "lucide-react";
import { endOfMonth, format, startOfMonth } from "date-fns";
import { rpc, supabase, unwrap } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useAction, useEmployees, useTabParam, empName } from "../lib/data";
import { fmtDate, fmtTime, minutesToHours, todayISO } from "../lib/format";
import { Avatar, Badge, Button, Card, Checkbox, DataTable, Input, Modal, PageHeader, Panel, Select, Tabs, Textarea } from "../components/ui";

interface Att {
  id: string; employee_id: string; attendance_date: string; check_in: string | null; check_out: string | null;
  status: string; is_wfh: boolean; is_late: boolean; work_minutes: number | null; source: string; note: string | null;
}

export function CheckInCard() {
  const { me } = useAuth();
  const today = useQuery({
    queryKey: ["att-today", me?.id],
    enabled: !!me,
    queryFn: async () => {
      const s = await rpc<{ my_attendance_today: Att | null; today: string }>("dashboard_summary");
      return s.my_attendance_today;
    },
  });
  const [wfh, setWfh] = useState(false);
  const inv = [["att-today"], ["dashboard_summary"], ["attendance"]];
  const checkIn = useAction(() => rpc<Att>("check_in", { _is_wfh: wfh }), { success: (r) => (r.is_late ? "Checked in (marked late)" : "Checked in"), invalidate: inv });
  const checkOut = useAction(() => rpc<Att>("check_out"), { success: "Checked out", invalidate: inv });
  const a = today.data;

  return (
    <Card title="Today">
      {!a?.check_in ? (
        <div className="space-y-3">
          <p className="text-sm text-subtle">You haven't checked in yet. Office hours 10:00–19:00.</p>
          <Checkbox label="Working from home today" checked={wfh} onChange={setWfh} />
          <Button className="w-full" onClick={() => checkIn.mutate(undefined)} loading={checkIn.isPending}><LogIn className="h-4 w-4" /> Check in</Button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-md bg-surface p-3"><div className="text-xs text-subtle">In</div><div className="text-lg font-bold">{fmtTime(a.check_in)}</div></div>
            <div className="rounded-md bg-surface p-3"><div className="text-xs text-subtle">Out</div><div className="text-lg font-bold">{a.check_out ? fmtTime(a.check_out) : "—"}</div></div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge value={a.status} />
            {a.is_wfh && <Badge value="wfh" label={<><Home className="mr-1 h-3 w-3" />WFH</>} />}
            {a.is_late && <Badge value="rejected" label="Late" />}
            {a.work_minutes != null && <span className="text-sm text-subtle">{minutesToHours(a.work_minutes)}</span>}
          </div>
          {!a.check_out && <Button variant="secondary" className="w-full" onClick={() => checkOut.mutate(undefined)} loading={checkOut.isPending}><LogOut className="h-4 w-4" /> Check out</Button>}
        </div>
      )}
    </Card>
  );
}

function RegularizeModal({ open, onClose, date }: { open: boolean; onClose: () => void; date?: string }) {
  const [f, setF] = useState({ date: date ?? todayISO(), in: "10:00", out: "19:00", status: "present", reason: "" });
  const save = useAction(() => rpc("request_regularization", {
    _date: f.date,
    _check_in: f.in ? new Date(`${f.date}T${f.in}`).toISOString() : null,
    _check_out: f.out ? new Date(`${f.date}T${f.out}`).toISOString() : null,
    _reason: f.reason, _status: f.status,
  }), { success: "Regularization requested", invalidate: [["regularizations"]], onDone: onClose });
  return (
    <Modal open={open} onClose={onClose} title="Request attendance correction">
      <form className="grid gap-4 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <Input label="Date" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} hint="Within 2 working days" />
        <Select label="Mark as" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} options={[{ value: "present", label: "Present" }, { value: "half_day", label: "Half day" }]} />
        <Input label="Check in" type="time" value={f.in} onChange={(e) => setF({ ...f, in: e.target.value })} />
        <Input label="Check out" type="time" value={f.out} onChange={(e) => setF({ ...f, out: e.target.value })} />
        <Textarea className="md:col-span-2" label="Reason" required value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
        <div className="flex justify-end gap-2 md:col-span-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending}>Submit</Button></div>
      </form>
    </Modal>
  );
}

const STATUSES = ["present", "half_day", "absent", "on_leave", "holiday", "weekly_off"];
const hhmm = (t: string | null) => (t ? format(new Date(t), "HH:mm") : "");

function EditAttendanceModal({ employee, date, row, onClose }: { employee: { id: string; full_name: string }; date: string; row?: Att; onClose: () => void }) {
  const [f, setF] = useState({ in: hhmm(row?.check_in ?? null), out: hhmm(row?.check_out ?? null), status: row?.status ?? "present", wfh: row?.is_wfh ?? false, late: row?.is_late ?? false, note: row?.note ?? "" });
  const at = (t: string) => (t ? new Date(`${date}T${t}:00`).toISOString() : null);
  const save = useAction(async () => unwrap(await supabase.from("attendance").upsert({
    employee_id: employee.id, attendance_date: date, check_in: at(f.in), check_out: at(f.out), status: f.status,
    is_wfh: f.wfh, is_late: f.late, note: f.note || null, source: "manual",
  }, { onConflict: "employee_id,attendance_date" })), { success: "Attendance saved", invalidate: [["attendance"]], onDone: onClose });
  const del = useAction(async () => unwrap(await supabase.from("attendance").delete().eq("id", row!.id)), { success: "Entry removed", invalidate: [["attendance"]], onDone: onClose });
  return (
    <Modal open title={`${employee.full_name} · ${fmtDate(date, "EEE, dd MMM yyyy")}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <div className="grid grid-cols-2 gap-3">
          <Input label="Check in" type="time" value={f.in} onChange={(e) => setF({ ...f, in: e.target.value })} />
          <Input label="Check out" type="time" value={f.out} onChange={(e) => setF({ ...f, out: e.target.value })} />
        </div>
        <Select label="Status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} options={STATUSES.map((x) => ({ value: x, label: x.replace("_", " ") }))} />
        <div className="flex flex-wrap gap-4"><Checkbox label="Work from home" checked={f.wfh} onChange={(v) => setF({ ...f, wfh: v })} /><Checkbox label="Late" checked={f.late} onChange={(v) => setF({ ...f, late: v })} /></div>
        <Textarea label="Reason for the change" required rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="e.g. Biometric failure, confirmed by manager" />
        <p className="text-xs text-subtle">Manual edits are recorded in the audit log.</p>
        <div className="flex justify-between gap-2">
          {row ? <Button type="button" variant="ghost" className="text-red-600" loading={del.isPending} onClick={() => confirm("Remove this attendance entry?") && del.mutate(undefined)}>Remove entry</Button> : <span />}
          <div className="flex gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending}>Save</Button></div>
        </div>
      </form>
    </Modal>
  );
}

function CompanyAttendance() {
  const [date, setDate] = useState(todayISO());
  const [filter, setFilter] = useState<"all" | "present" | "absent" | "leave" | "half">("all");
  const [edit, setEdit] = useState<{ employee: { id: string; full_name: string }; row?: Att } | null>(null);
  const emps = useQuery({
    queryKey: ["employees", "attendance-list"],
    queryFn: async () => unwrap(await supabase.from("employees").select("id, emp_code, full_name, avatar_url, date_of_joining").in("status", ["active", "on_notice"]).order("full_name")) as { id: string; emp_code: string; full_name: string; avatar_url: string | null; date_of_joining: string }[],
  });
  const q = useQuery({
    queryKey: ["attendance", "company", date],
    queryFn: async () => unwrap(await supabase.from("attendance").select("*").eq("attendance_date", date)) as Att[],
  });
  const leave = useQuery({
    queryKey: ["attendance", "leave-on", date],
    queryFn: async () => unwrap(await supabase.from("leave_requests").select("employee_id").eq("status", "approved").lte("start_date", date).gte("end_date", date)) as { employee_id: string }[],
  });
  const byEmp = new Map((q.data ?? []).map((r) => [r.employee_id, r]));
  const onLeave = new Set((leave.data ?? []).map((l) => l.employee_id));
  const all = (emps.data ?? []).filter((e) => e.date_of_joining <= date).map((e) => {
    const r = byEmp.get(e.id);
    const kind = r ? (r.status === "half_day" ? "half" : r.status === "on_leave" ? "leave" : r.status === "absent" ? "absent" : "present") : onLeave.has(e.id) ? "leave" : "absent";
    return { e, r, kind };
  });
  const n = (k: string) => all.filter((x) => x.kind === k).length;
  const rows = filter === "all" ? all : all.filter((x) => x.kind === filter);
  const tiles = [
    { k: "present" as const, label: "Present", cls: "bg-[#eefaf2] text-green-700" }, { k: "absent" as const, label: "Absent", cls: "bg-[#fff0f2] text-red-600" },
    { k: "leave" as const, label: "On Leave", cls: "bg-[#fff6e9] text-[#c26d00]" }, { k: "half" as const, label: "Half Day", cls: "bg-[#f4f0ff] text-[#6d4ce6]" },
  ];
  const badge = { present: <Badge value="approved" label="Present" />, absent: <Badge value="rejected" label="Absent" />, leave: <Badge value="pending" label="On Leave" />, half: <Badge value="on_leave" label="Half Day" /> };
  return (
    <Panel title="Attendance" action={<div className="w-[180px]"><Input label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>}>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.map((t) => (
          <button key={t.k} aria-pressed={filter === t.k} onClick={() => setFilter(filter === t.k ? "all" : t.k)}
            className={`rounded-lg p-3 text-center transition-shadow ${t.cls} ${filter === t.k ? "ring-2 ring-current" : ""}`}>
            <div className="text-sm font-semibold">{t.label}</div><div className="text-2xl font-bold tabular-nums text-ink">{n(t.k)}</div>
          </button>
        ))}
      </div>
      <DataTable rows={rows} loading={q.isLoading || emps.isLoading} rowKey={(x) => x.e.id} onRowClick={(x) => setEdit({ employee: x.e, row: x.r })} columns={[
        { key: "e", header: "Employee", cell: ({ e }) => <div className="flex items-center gap-2"><Avatar name={e.full_name} url={e.avatar_url} size={32} /><b>{e.full_name}</b></div> },
        { key: "s", header: "Status", cell: ({ r, kind }) => <span className="flex flex-wrap gap-1">{badge[kind as keyof typeof badge]}{r?.is_late && <Badge value="rejected" label="Late" />}{r?.is_wfh && <Badge value="wfh" label="WFH" />}{r?.source === "manual" && <Badge value="draft" label="Edited" />}</span> },
        { key: "in", header: "Check In", cell: ({ r }) => fmtTime(r?.check_in) },
        { key: "out", header: "Check Out", cell: ({ r }) => fmtTime(r?.check_out) },
      ]} />
      <p className="mt-3 text-xs text-muted">Absent includes anyone who hasn't checked in. Click a row to mark or correct attendance; edits are audited.</p>
      {edit && <EditAttendanceModal employee={edit.employee} date={date} row={edit.row} onClose={() => setEdit(null)} />}
    </Panel>
  );
}

export default function Attendance() {
  const { me, isManager, isHr } = useAuth();
  const [tab, setTab] = useTabParam<"mine" | "requests" | "team" | "company">(isHr ? "company" : "mine");
  const [month, setMonth] = useState(format(new Date(), "yyyy-MM"));
  const [teamDate, setTeamDate] = useState(todayISO());
  const [reg, setReg] = useState(false);
  const emps = useEmployees();

  const from = format(startOfMonth(new Date(`${month}-01`)), "yyyy-MM-dd");
  const to = format(endOfMonth(new Date(`${month}-01`)), "yyyy-MM-dd");
  const mine = useQuery({
    queryKey: ["attendance", "mine", me?.id, month], enabled: !!me,
    queryFn: async () => unwrap(await supabase.from("attendance").select("*").eq("employee_id", me!.id).gte("attendance_date", from).lte("attendance_date", to).order("attendance_date", { ascending: false })) as Att[],
  });
  const regs = useQuery({
    queryKey: ["regularizations", "mine", me?.id], enabled: !!me && tab === "requests",
    queryFn: async () => unwrap(await supabase.from("attendance_regularizations").select("*").eq("employee_id", me!.id).order("created_at", { ascending: false })) as any[],
  });
  const team = useQuery({
    queryKey: ["attendance", "team", teamDate], enabled: tab === "team",
    queryFn: async () => unwrap(await supabase.from("attendance").select("*").eq("attendance_date", teamDate)) as Att[],
  });

  const stats = (mine.data ?? []).reduce((a, r) => {
    a[r.status] = (a[r.status] ?? 0) + 1; if (r.is_late) a.late++; if (r.is_wfh) a.wfh++; return a;
  }, { late: 0, wfh: 0 } as Record<string, number>);

  return (
    tab === "company" && isHr ? <CompanyAttendance /> : <div>
      <PageHeader title={isHr ? "My Attendance" : "Attendance"} subtitle="Late after 15 min grace · under 4 h = half day · 4 WFH days a month"
        actions={<Button variant="secondary" onClick={() => setReg(true)}>Request correction</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "mine", label: "My attendance" }, { id: "requests", label: "My corrections" }, ...(!isHr && isManager ? [{ id: "team" as const, label: "Team" }] : [])]} />

      {tab === "mine" && (
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="space-y-5">
            <CheckInCard />
            <Card title="This month">
              <dl className="grid grid-cols-2 gap-2 text-sm">
                {[["Present", stats.present ?? 0], ["Half day", stats.half_day ?? 0], ["Late", stats.late], ["WFH", stats.wfh]].map(([k, v]) => (
                  <div key={k} className="rounded-md bg-surface p-2"><dt className="text-xs text-subtle">{k}</dt><dd className="text-xl font-bold">{v}</dd></div>
                ))}
              </dl>
            </Card>
          </div>
          <div className="lg:col-span-2">
            <div className="mb-3 max-w-[200px]"><Input label="Month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></div>
            <DataTable rows={mine.data} loading={mine.isLoading} rowKey={(r) => r.id} columns={[
              { key: "d", header: "Date", cell: (r) => fmtDate(r.attendance_date, "EEE, dd MMM") },
              { key: "in", header: "In", cell: (r) => fmtTime(r.check_in) },
              { key: "out", header: "Out", cell: (r) => fmtTime(r.check_out) },
              { key: "h", header: "Hours", cell: (r) => minutesToHours(r.work_minutes) },
              { key: "s", header: "Status", cell: (r) => <div className="flex gap-1"><Badge value={r.status} />{r.is_late && <Badge value="rejected" label="Late" />}{r.is_wfh && <Badge value="wfh" label="WFH" />}</div> },
            ]} />
          </div>
        </div>
      )}

      {tab === "requests" && (
        <DataTable rows={regs.data} loading={regs.isLoading} rowKey={(r) => r.id} columns={[
          { key: "d", header: "Date", cell: (r) => fmtDate(r.attendance_date) },
          { key: "t", header: "Times", cell: (r) => `${fmtTime(r.check_in)} – ${fmtTime(r.check_out)}` },
          { key: "r", header: "Reason", cell: (r) => r.reason },
          { key: "s", header: "Status", cell: (r) => <Badge value={r.status} /> },
          { key: "n", header: "Note", cell: (r) => r.review_note ?? "—" },
        ]} />
      )}

      {tab === "team" && (
        <div>
          <div className="mb-3 max-w-[200px]"><Input label="Date" type="date" value={teamDate} onChange={(e) => setTeamDate(e.target.value)} /></div>
          <DataTable rows={team.data} loading={team.isLoading} rowKey={(r) => r.id} empty={<p className="p-6 text-center text-subtle">No check-ins recorded for this date.</p>} columns={[
            { key: "e", header: "Employee", cell: (r) => empName(emps.data, r.employee_id) },
            { key: "in", header: "In", cell: (r) => fmtTime(r.check_in) },
            { key: "out", header: "Out", cell: (r) => fmtTime(r.check_out) },
            { key: "h", header: "Hours", cell: (r) => minutesToHours(r.work_minutes) },
            { key: "s", header: "Status", cell: (r) => <div className="flex gap-1"><Badge value={r.status} />{r.is_late && <Badge value="rejected" label="Late" />}{r.is_wfh && <Badge value="wfh" label="WFH" />}</div> },
          ]} />
        </div>
      )}
      {reg && <RegularizeModal open onClose={() => setReg(false)} />}
    </div>
  );
}
