import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Check, ChevronLeft, ChevronRight, Clock, FileCheck2, LogOut as ExitIcon, Receipt, Target, CalendarDays, CalendarClock, UserPlus } from "lucide-react";
import { Paperclip, X } from "lucide-react";
import { openSignedFile, rpc, supabase, unwrap } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useAction, useEmployees, useLeaveTypes, useTabParam, empName } from "../lib/data";
import { useHrActions } from "./HrDashboard";
import { useSearchParams } from "react-router-dom";
import { fmtDate, fmtMoney, fmtTime } from "../lib/format";
import { Badge, Button, DataTable, Empty, Input, Modal, PageHeader, Panel, Spinner, Tabs, Textarea } from "../components/ui";

type Kind = "leave" | "comp_off" | "regularization" | "expense";
const FN: Record<Kind, { fn: string; id: string }> = {
  leave: { fn: "review_leave", id: "_request_id" },
  comp_off: { fn: "review_comp_off", id: "_credit_id" },
  regularization: { fn: "review_regularization", id: "_id" },
  expense: { fn: "review_expense", id: "_claim_id" },
};

function Decide({ kind, row, approve, onClose }: { kind: Kind; row: any; approve: boolean; onClose: () => void }) {
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState(String(row.policy_limit != null ? Math.min(Number(row.amount), Number(row.policy_limit)) : row.amount ?? ""));
  const go = useAction(() => rpc(FN[kind].fn, {
    [FN[kind].id]: row.id, _approve: approve, _note: note || null,
    ...(kind === "expense" && approve ? { _approved_amount: Number(amount) } : {}),
  }), { success: approve ? "Approved" : "Rejected", invalidate: [["approvals"], ["dashboard_summary"]], onDone: onClose });
  return (
    <Modal open onClose={onClose} title={approve ? "Approve request" : "Reject request"}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); go.mutate(undefined); }}>
        {kind === "expense" && approve && <Input label="Approved amount" type="number" step="0.01" min="0" required value={amount} onChange={(e) => setAmount(e.target.value)} hint={row.policy_limit != null ? `Claimed ${fmtMoney(row.amount)} · policy limit ${fmtMoney(row.policy_limit)}` : `Claimed ${fmtMoney(row.amount)}`} />}
        <Textarea label={approve ? "Note (optional)" : "Reason for rejection"} required={!approve} value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant={approve ? "primary" : "danger"} loading={go.isPending}>{approve ? "Approve" : "Reject"}</Button></div>
      </form>
    </Modal>
  );
}

function ApprovalsQueue({ hub = false }: { hub?: boolean }) {
  const { me, isHr, isPayroll, is } = useAuth();
  const director = is("super_admin");
  const forDirector = useQuery({
    queryKey: ["approvals", "director"], enabled: director,
    queryFn: async () => {
      const comp = await supabase.from("compensation_requests").select("id", { count: "exact", head: true }).eq("status", "pending");
      const runs = unwrap(await supabase.from("payroll_runs").select("id").eq("status", "draft").not("submitted_at", "is", null)) as { id: string }[];
      return { comp: comp.count ?? 0, payroll: runs.length };
    },
  });
  const [tab, setTab] = useTabParam<Kind>("leave", "kind");
  const [status, setStatus] = useState<"pending" | "all">("pending");
  const [decide, setDecide] = useState<{ row: any; approve: boolean } | null>(null);
  const emps = useEmployees(true);
  const types = useLeaveTypes();
  const table = { leave: "leave_requests", comp_off: "comp_off_credits", regularization: "attendance_regularizations", expense: "expense_claims" }[tab];
  const order = { leave: "start_date", comp_off: "work_date", regularization: "attendance_date", expense: "expense_date" }[tab];

  const q = useQuery({
    queryKey: ["approvals", tab, status],
    queryFn: async () => {
      let qb = supabase.from(table).select("*").order(order, { ascending: status === "pending" }).limit(200);
      if (status === "pending") qb = qb.eq("status", "pending");
      if (me) qb = qb.neq("employee_id", me.id);
      return unwrap(await qb) as any[];
    },
  });
  const pay = useAction((id: string) => rpc("mark_expense_paid", { _claim_id: id }), { success: "Marked paid", invalidate: [["approvals"]] });

  const who = { key: "e", header: "Employee", cell: (r: any) => <b>{empName(emps.data, r.employee_id)}</b> };
  const st = { key: "s", header: "Status", cell: (r: any) => <div><Badge value={r.status} />{r.review_note && <div className="mt-1 max-w-48 text-xs text-subtle">{r.review_note}</div>}</div> };
  const actions = {
    key: "a", header: "", className: "text-right", cell: (r: any) => r.status === "pending" ? (
      <div className="flex justify-end gap-1">
        <Button variant="secondary" onClick={() => setDecide({ row: r, approve: true })}><Check className="h-4 w-4" /> Approve</Button>
        <Button variant="ghost" onClick={() => setDecide({ row: r, approve: false })}><X className="h-4 w-4" /> Reject</Button>
      </div>
    ) : tab === "expense" && r.status === "approved" && isPayroll && !r.payroll_run_id
      ? <Button variant="ghost" onClick={() => confirm("Mark this claim as paid outside payroll?") && pay.mutate(r.id)}>Mark paid</Button> : null,
  };

  const cols: Record<Kind, any[]> = {
    leave: [who,
      { key: "t", header: "Type", cell: (r: any) => types.data?.find((t) => t.id === r.leave_type_id)?.code },
      { key: "d", header: "Dates", cell: (r: any) => r.start_date === r.end_date ? fmtDate(r.start_date) : `${fmtDate(r.start_date, "dd MMM")} – ${fmtDate(r.end_date)}` },
      { key: "n", header: "Days", cell: (r: any) => Number(r.days) },
      { key: "r", header: "Reason", cell: (r: any) => <div className="max-w-xs">{r.reason ?? "—"}{r.attachment_path && <button className="ml-2 inline-flex items-center gap-1 text-primary" onClick={() => openSignedFile("employee-documents", r.attachment_path)}><Paperclip className="h-3 w-3" />doc</button>}{r.document_required && !r.attachment_path && <div className="text-xs text-amber-700">Certificate pending</div>}</div> },
      st, actions],
    comp_off: [who,
      { key: "d", header: "Worked on", cell: (r: any) => fmtDate(r.work_date, "EEE, dd MMM yyyy") },
      { key: "r", header: "Reason", cell: (r: any) => r.reason ?? "—" }, st, actions],
    regularization: [who,
      { key: "d", header: "Date", cell: (r: any) => fmtDate(r.attendance_date) },
      { key: "t", header: "Times", cell: (r: any) => `${fmtTime(r.check_in)} – ${fmtTime(r.check_out)}` },
      { key: "m", header: "As", cell: (r: any) => <Badge value={r.requested_status} /> },
      { key: "r", header: "Reason", cell: (r: any) => r.reason }, st, actions],
    expense: [who,
      { key: "d", header: "Date", cell: (r: any) => fmtDate(r.expense_date) },
      { key: "c", header: "Category", cell: (r: any) => <div>{r.category}<div className="text-xs text-subtle">{[r.vehicle_mode, r.from_to, r.km && `${r.km} km`, r.quantity && `× ${r.quantity}`].filter(Boolean).join(" · ")}</div></div> },
      { key: "a2", header: "Amount", cell: (r: any) => <div>{fmtMoney(r.amount)}{r.policy_limit != null && <div className={`text-xs ${Number(r.amount) > Number(r.policy_limit) ? "text-amber-700" : "text-subtle"}`}>Limit {fmtMoney(r.policy_limit)}</div>}{r.late_submission && <div className="text-xs text-red-600">Late submission</div>}</div> },
      { key: "rc", header: "Receipt", cell: (r: any) => r.receipt_path ? <button className="text-primary" onClick={() => openSignedFile("receipts", r.receipt_path)}><Paperclip className="h-4 w-4" /></button> : <span className="text-xs text-amber-700">None</span> },
      st, actions],
  };

  return (
    <div>
      {hub && <Link to="/approvals" className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary hover:underline"><ChevronLeft className="h-4 w-4" /> All approvals</Link>}
      <PageHeader title="Approvals" subtitle={isHr ? "All requests across the company" : "Requests from your team"}
        actions={<select aria-label="Filter" className="field w-auto" value={status} onChange={(e) => setStatus(e.target.value as "pending" | "all")}><option value="pending">Pending</option><option value="all">All (latest 200)</option></select>} />
      {director && !!(forDirector.data?.comp || forDirector.data?.payroll) && (
        <div className="mb-4 flex flex-wrap gap-3 rounded-lg bg-surface p-4 text-sm">
          <b className="text-accent">Waiting for your approval:</b>
          {!!forDirector.data?.payroll && <Link to="/payroll" className="font-semibold text-primary hover:underline">{forDirector.data.payroll} payroll run{forDirector.data.payroll > 1 ? "s" : ""}</Link>}
          {!!forDirector.data?.comp && <Link to="/compensation" className="font-semibold text-primary hover:underline">{forDirector.data.comp} salary / bonus request{forDirector.data.comp > 1 ? "s" : ""}</Link>}
        </div>
      )}
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "leave", label: "Leave" }, { id: "comp_off", label: "Comp off" }, { id: "regularization", label: "Attendance" }, { id: "expense", label: "Reimbursements" }]} />
      <DataTable rows={q.data} loading={q.isLoading} rowKey={(r) => r.id} columns={cols[tab]} empty={<Empty title={status === "pending" ? "All caught up" : "Nothing found"} />} />
      {decide && <Decide kind={tab} row={decide.row} approve={decide.approve} onClose={() => setDecide(null)} />}
    </div>
  );
}

/** HR: approvals hub (master UI screen 14). */
function ApprovalsHub() {
  const h = useHrActions();
  const extra = useQuery({
    queryKey: ["approvals", "hub-extra"],
    queryFn: async () => {
      const c = async (t: string) => (await supabase.from(t).select("id", { count: "exact", head: true }).eq("status", "pending")).count ?? 0;
      const [comp_off, expense] = await Promise.all([c("comp_off_credits"), c("expense_claims")]);
      return { comp_off, expense };
    },
  });
  if (h.isLoading) return <Spinner />;
  const a = h.data;
  const items = [
    { label: "Leave Approvals", n: a?.leave_pending ?? 0, to: "/approvals?view=queue&kind=leave", icon: CalendarDays, tone: "bg-[#fff6e9] text-[#c26d00]" },
    { label: "Onboarding Approvals", n: a?.onboarding_tasks ?? 0, to: "/onboarding", icon: UserPlus, tone: "bg-[#f4f0ff] text-[#6d4ce6]" },
    { label: "Document Verifications", n: a?.documents_to_verify ?? 0, to: "/documents?tab=employee", icon: FileCheck2, tone: "bg-[#edf4fd] text-[#2f80ed]" },
    { label: "Appraisal Approvals", n: a?.appraisal_reviews ?? 0, to: "/kra?tab=cycle", icon: Target, tone: "bg-[#fff0f2] text-[#e5484d]" },
    { label: "Exit Clearances", n: a?.exit_clearance ?? 0, to: "/exits?tab=clearance", icon: ExitIcon, tone: "bg-[#fff0f2] text-[#e5484d]" },
    // Shown only when something is waiting, so nothing is missed
    ...(a?.corrections_pending ? [{ label: "Attendance Corrections", n: a.corrections_pending, to: "/approvals?view=queue&kind=regularization", icon: CalendarClock, tone: "bg-[#eefaf2] text-green-700" }] : []),
    ...(extra.data?.comp_off ? [{ label: "Comp Off Requests", n: extra.data.comp_off, to: "/approvals?view=queue&kind=comp_off", icon: Clock, tone: "bg-[#eefaf2] text-green-700" }] : []),
    ...(extra.data?.expense ? [{ label: "Reimbursements", n: extra.data.expense, to: "/approvals?view=queue&kind=expense", icon: Receipt, tone: "bg-[#eefaf2] text-green-700" }] : []),
  ];
  return (
    <Panel title="Approvals">
      <ul className="divide-y divide-line">
        {items.map(({ label, n, to, icon: Icon, tone }) => (
          <li key={label}>
            <Link to={to} className="flex min-h-14 items-center gap-3 px-1 hover:bg-surface/50">
              <span className={`flex h-9 w-9 items-center justify-center rounded-md ${tone}`} aria-hidden><Icon className="h-5 w-5" /></span>
              <span className="flex-1 font-semibold text-ink">{label}</span>
              <span className={`min-w-8 rounded-md px-2 py-0.5 text-center text-sm font-bold tabular-nums ${n ? "bg-red-50 text-red-600" : "bg-surface text-muted"}`}>{n}</span>
              <ChevronRight className="h-4 w-4 text-muted" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export default function Approvals() {
  const { is } = useAuth();
  const [sp] = useSearchParams();
  const hrOnly = is("hr") && !is("super_admin");
  if (hrOnly && sp.get("view") !== "queue") return <ApprovalsHub />;
  return <ApprovalsQueue hub={hrOnly} />;
}
