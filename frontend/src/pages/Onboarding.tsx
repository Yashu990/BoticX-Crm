import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { addMonths, differenceInCalendarDays, parseISO } from "date-fns";
import { rpc, supabase, unwrap } from "../lib/supabase";
import { useAction, useSettings, useTabParam } from "../lib/data";
import { fmtDate } from "../lib/format";
import { Plus } from "lucide-react";
import { Avatar, Badge, Button, DataTable, Modal, Panel, Tabs } from "../components/ui";
import { ChecklistPanel } from "../components/EmployeePanels";

interface Row {
  id: string; emp_code: string; full_name: string; date_of_joining: string; employment_type: string; status: string;
  confirmation_date: string | null; probation_end_date: string | null; avatar_url: string | null;
  departments: { name: string } | null; designations: { title: string } | null;
}

export default function Onboarding() {
  const settings = useSettings();
  const [tab, setTab] = useTabParam<"all" | "progress" | "completed" | "probation">("all");
  const [open, setOpen] = useState<Row | null>(null);

  const emps = useQuery({
    queryKey: ["onboarding", "employees"],
    queryFn: async () => unwrap(await supabase.from("employees")
      .select("id, emp_code, full_name, avatar_url, date_of_joining, employment_type, status, confirmation_date, probation_end_date, departments(name), designations(title)")
      .in("status", ["active", "on_notice"]).order("date_of_joining", { ascending: false })) as unknown as Row[],
  });
  const progress = useQuery({
    queryKey: ["checklist_progress", "joining"],
    queryFn: async () => unwrap(await supabase.from("checklist_progress").select("*").eq("kind", "joining")) as { employee_id: string; total_items: number; completed_items: number; completion_pct: number }[],
  });
  const confirm = useAction((id: string) => rpc("confirm_employee", { _employee_id: id }),
    { success: "Employee confirmed: Earned Leave is now available", invalidate: [["onboarding"], ["hr_actions"], ["employees"]] });

  const months = Number(settings.data?.probation_months ?? 6);
  const probEnd = (r: Row) => r.probation_end_date ?? addMonths(parseISO(r.date_of_joining), months).toISOString().slice(0, 10);
  const pg = (id: string) => progress.data?.find((p) => p.employee_id === id);

  const recent = (d: string | null) => !!d && differenceInCalendarDays(new Date(), parseISO(d)) <= 90;
  const joining = (emps.data ?? []).filter((r) => r.status === "active" && (!r.confirmation_date || recent(r.date_of_joining) || recent(r.confirmation_date)));
  const probation = (emps.data ?? []).filter((r) => !r.confirmation_date && ["full_time", "part_time"].includes(r.employment_type))
    .sort((a, b) => probEnd(a).localeCompare(probEnd(b)));

  const pctOf = (id: string) => Number(pg(id)?.completion_pct ?? 0);
  const done = joining.filter((r) => pctOf(r.id) >= 100);
  const going = joining.filter((r) => pctOf(r.id) < 100);
  const list = tab === "progress" ? going : tab === "completed" ? done : joining;
  const barColor = (v: number) => (v >= 60 ? "bg-green-500" : v >= 30 ? "bg-amber-500" : "bg-red-500");

  return (
    <Panel title="Onboarding" action={<Link to="/employees/new?from=onboarding"><Button><Plus className="h-4 w-4" /> New Onboarding</Button></Link>}>
      <Tabs variant="underline" value={tab} onChange={setTab} tabs={[
        { id: "all", label: `All (${joining.length})` }, { id: "progress", label: `In Progress (${going.length})` },
        { id: "completed", label: `Completed (${done.length})` }, { id: "probation", label: `Probation (${probation.length})` },
      ]} />

      {tab !== "probation" && (
        <DataTable rows={list} loading={emps.isLoading} rowKey={(r) => r.id} onRowClick={setOpen}
          empty={<p className="p-6 text-center text-muted">No one here. New joiners appear until they are confirmed.</p>} columns={[
            { key: "e", header: "Employee", cell: (r) => <div className="flex items-center gap-2"><Avatar name={r.full_name} url={r.avatar_url} size={32} /><b>{r.full_name}</b></div> },
            { key: "d", header: "Department", cell: (r) => r.departments?.name ?? "—" },
            { key: "j", header: "Start Date", cell: (r) => fmtDate(r.date_of_joining) },
            { key: "p", header: "Progress", cell: (r) => {
              const v = pctOf(r.id);
              return (
                <div className="flex min-w-[160px] items-center gap-3" title={pg(r.id) ? `${pg(r.id)!.completed_items}/${pg(r.id)!.total_items} checklist items done` : "Checklist not started"}>
                  <div className="h-2 flex-1 rounded-full bg-surface"><div className={`h-2 rounded-full ${barColor(v)}`} style={{ width: `${Math.max(v, 3)}%` }} /></div>
                  <b className="w-10 text-right tabular-nums">{v}%</b>
                </div>
              );
            } },
          ]} />
      )}

      {tab === "probation" && (
        <DataTable rows={probation} loading={emps.isLoading} rowKey={(r) => r.id}
          empty={<p className="p-6 text-center text-subtle">Nobody is on probation.</p>} columns={[
            { key: "e", header: "Employee", cell: (r) => <Link to={`/employees/${r.id}`} className="hover:underline"><b>{r.full_name}</b><div className="text-xs text-subtle">{r.emp_code}</div></Link> },
            { key: "j", header: "Joined", cell: (r) => fmtDate(r.date_of_joining) },
            { key: "pe", header: "Probation ends", cell: (r) => {
              const days = differenceInCalendarDays(parseISO(probEnd(r)), new Date());
              return <div>{fmtDate(probEnd(r))}<div className="text-xs">{days < 0 ? <Badge value="rejected" label={`${-days} days overdue`} /> : days <= 30 ? <Badge value="pending" label={`in ${days} days`} /> : <span className="text-subtle">in {days} days</span>}</div></div>;
            } },
            { key: "a", header: "", cell: (r) => <Button variant="secondary" loading={confirm.isPending && confirm.variables === r.id} onClick={() => { if (confirm.isPending) return; if (window.confirm(`Confirm ${r.full_name}'s employment from today?`)) confirm.mutate(r.id); }}>Confirm employment</Button> },
          ]} />
      )}

      {open && (
        <Modal open wide title={`Joining checklist · ${open.full_name}`} onClose={() => setOpen(null)}>
          <ChecklistPanel employeeId={open.id} kind="joining" />
          <div className="mt-4 text-right"><Link to={`/employees/${open.id}`} className="text-sm font-semibold text-primary hover:underline">Open full profile</Link></div>
        </Modal>
      )}
    </Panel>
  );
}
