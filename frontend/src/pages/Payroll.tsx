import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Eye, FileDown, Mail, Plus, RotateCcw, Trash2 } from "lucide-react";
import { callFunction, openSignedFile, rpc, supabase, unwrap } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useAction, useEmployees, useTabParam, empName } from "../lib/data";
import { fmtDate, fmtDateTime, fmtMoney, MONTHS, todayISO } from "../lib/format";
import { Badge, Button, Card, DataTable, Empty, Input, Modal, PageHeader, Select, Stat, Tabs, useToast } from "../components/ui";
import { PayslipView, type Payslip } from "./Payslips";
import type { Inputs } from "./PayrollInputs";

interface Run { id: string; month: number; year: number; status: string; employee_count: number; total_gross: number; total_deductions: number; total_reimbursements: number; total_net: number; total_employer_cost: number; generated_at: string | null; approved_at: string | null; paid_at: string | null; notes: string | null; submitted_at: string | null; payment_date: string | null; payment_reference: string | null }

function RunDetail({ run, onBack }: { run: Run; onBack: () => void }) {
  const { is } = useAuth();
  const toast = useToast();
  const emps = useEmployees(true);
  const [view, setView] = useState<Payslip | null>(null);
  const slips = useQuery({ queryKey: ["payroll", "slips", run.id], queryFn: async () => unwrap(await supabase.from("payslips").select("*").eq("payroll_run_id", run.id).order("net_pay", { ascending: false })) as Payslip[] });
  const inv = [["payroll"]];
  const approve = useAction(() => rpc("approve_payroll", { _run_id: run.id }), { success: "Payroll approved: payslips are now visible to employees", invalidate: inv, onDone: onBack });
  const submit = useAction(() => rpc("submit_payroll", { _run_id: run.id }), { success: "Sent to the Director for approval", invalidate: inv });
  const [payForm, setPayForm] = useState<{ date: string; ref: string } | null>(null);
  const paid = useAction(() => rpc("mark_payroll_paid", { _run_id: run.id, _payment_date: payForm!.date, _reference: payForm!.ref }), { success: "Salary payment recorded", invalidate: inv, onDone: () => { setPayForm(null); onBack(); } });
  const director = is("super_admin");
  const runner = is("super_admin", "accounts");
  const submitted = !!run.submitted_at && (!run.generated_at || run.submitted_at >= run.generated_at);
  const reopen = useAction(() => rpc("reopen_payroll", { _run_id: run.id }), { success: "Reopened as draft", invalidate: inv, onDone: onBack });
  const regen = useAction(() => rpc("generate_payroll", { _month: run.month, _year: run.year }), { success: "Recalculated", invalidate: inv });
  const pdfs = useAction((send_email: boolean) => callFunction<{ total: number; succeeded: number; results: { ok: boolean; error?: string }[] }>("generate-payslips", { payroll_run_id: run.id, send_email }),
    { success: (r) => `${r.succeeded}/${r.total} payslip PDFs ready${r.results.some((x) => !x.ok) ? ` · failed: ${r.results.filter((x) => !x.ok).map((x) => x.error).join("; ")}` : ""}`, invalidate: [["payroll", "slips", run.id]] });
  const cur = slips.data?.[0]?.currency;
  const mixed = new Set(slips.data?.map((s) => s.currency)).size > 1;

  return (
    <div>
      <button onClick={onBack} className="mb-3 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary hover:underline"><ArrowLeft className="h-4 w-4" /> All payroll runs</button>
      <PageHeader title={`Payroll · ${MONTHS[run.month - 1]} ${run.year}`} subtitle={<span className="flex flex-wrap items-center gap-2"><Badge value={run.status} />{run.status === "draft" && submitted && <Badge value="pending" label="Awaiting Director approval" />}{run.employee_count} employees{run.approved_at && ` · approved ${fmtDateTime(run.approved_at)}`}{run.payment_date && ` · paid ${fmtDate(run.payment_date)}`}{run.payment_reference && ` · ref ${run.payment_reference}`}</span>}
        actions={<>
          {run.status === "draft" && runner && <><Button variant="secondary" loading={regen.isPending} onClick={() => regen.mutate(undefined)}><RotateCcw className="h-4 w-4" /> Recalculate</Button>
            {director
              ? <Button loading={approve.isPending} onClick={() => confirm("Approve this payroll? Employees will see their payslips.") && approve.mutate(undefined)}>Approve</Button>
              : !submitted && <Button loading={submit.isPending} onClick={() => confirm("Send this payroll to the Director for approval?") && submit.mutate(undefined)}>Submit for approval</Button>}</>}
          {run.status !== "draft" && runner && <><Button variant="secondary" loading={pdfs.isPending} onClick={() => pdfs.mutate(false)}><FileDown className="h-4 w-4" /> Generate PDFs</Button>
            <Button variant="secondary" loading={pdfs.isPending} onClick={() => confirm("Generate PDFs and email every employee their payslip?") && pdfs.mutate(true)}><Mail className="h-4 w-4" /> PDFs + email</Button></>}
          {run.status === "approved" && is("super_admin", "accounts") && <Button onClick={() => setPayForm({ date: todayISO(), ref: "" })}>Record payment</Button>}
          {run.status === "approved" && director && <Button variant="ghost" onClick={() => confirm("Reopen as draft? Employees will stop seeing these payslips.") && reopen.mutate(undefined)}>Reopen</Button>}
        </>} />
      {mixed && <p className="mb-3 text-sm text-subtle">This run has staff paid in different currencies; totals below add them up as numbers.</p>}
      <div className="mb-5 grid grid-cols-2 gap-4 md:grid-cols-5">
        <Stat label="Gross" value={fmtMoney(run.total_gross, mixed ? "INR" : cur)} />
        <Stat label="Deductions" value={fmtMoney(run.total_deductions, mixed ? "INR" : cur)} />
        <Stat label="Reimbursements" value={fmtMoney(run.total_reimbursements, mixed ? "INR" : cur)} />
        <Stat label="Net payout" value={fmtMoney(run.total_net, mixed ? "INR" : cur)} />
        <Stat label="Employer cost" value={fmtMoney(run.total_employer_cost, mixed ? "INR" : cur)} />
      </div>
      <DataTable rows={slips.data} loading={slips.isLoading} rowKey={(r) => r.id} columns={[
        { key: "e", header: "Employee", cell: (r) => <div><b>{empName(emps.data, r.employee_id)}</b><div className="text-xs text-subtle">{r.employee_snapshot?.emp_code}</div></div> },
        { key: "d", header: "Paid / LOP", cell: (r) => <>{Number(r.paid_days)} <span className="text-subtle">/ {Number(r.lop_days)}</span>{r.late_marks > 0 && <div className="text-xs text-amber-700">{r.late_marks} late</div>}</> },
        { key: "g", header: "Gross", cell: (r) => fmtMoney(r.gross_earnings, r.currency) },
        { key: "x", header: "Deductions", cell: (r) => fmtMoney(r.total_deductions, r.currency) },
        { key: "rb", header: "Reimb.", cell: (r) => Number(r.reimbursements) ? fmtMoney(r.reimbursements, r.currency) : "—" },
        { key: "n", header: "Net", cell: (r) => <b>{fmtMoney(r.net_pay, r.currency)}</b> },
        { key: "a", header: "", className: "text-right", cell: (r) => (
          <div className="flex justify-end gap-1">
            <button aria-label="View" className="flex h-11 w-11 items-center justify-center rounded-md text-accent hover:bg-surface" onClick={() => setView(r)}><Eye className="h-4 w-4" /></button>
            {r.pdf_path && <button aria-label="PDF" className="flex h-11 w-11 items-center justify-center rounded-md text-primary hover:bg-surface" onClick={() => openSignedFile("payslips", r.pdf_path!).catch(toast.err)}><FileDown className="h-4 w-4" /></button>}
          </div>) },
      ]} />
      <Modal open={!!view} onClose={() => setView(null)} title="Payslip" wide>{view && <PayslipView slip={view} />}</Modal>
      <Modal open={!!payForm} onClose={() => setPayForm(null)} title="Record salary payment">
        {payForm && (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); paid.mutate(undefined); }}>
            <Input label="Payment date" type="date" required value={payForm.date} onChange={(e) => setPayForm({ ...payForm, date: e.target.value })} />
            <Input label="Transaction reference" required value={payForm.ref} onChange={(e) => setPayForm({ ...payForm, ref: e.target.value })} placeholder="Bank / NEFT / UTR reference" />
            <p className="text-xs text-subtle">Reimbursements included in this run are marked paid too.</p>
            <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setPayForm(null)}>Cancel</Button><Button type="submit" loading={paid.isPending}>Mark paid</Button></div>
          </form>
        )}
      </Modal>
    </div>
  );
}

function Adjustments() {
  const { is } = useAuth();
  const director = is("super_admin");
  const emps = useEmployees();
  const now = new Date();
  const [period, setPeriod] = useState({ month: now.getMonth() + 1, year: now.getFullYear() });
  const [f, setF] = useState({ employee_id: "", type: director ? "earning" : "deduction", label: "", amount: "" });
  const key = ["payroll", "adjustments", period];
  const q = useQuery({ queryKey: key, queryFn: async () => unwrap(await supabase.from("payroll_adjustments").select("*").eq("month", period.month).eq("year", period.year).order("created_at")) as any[] });
  const add = useAction(async () => unwrap(await supabase.from("payroll_adjustments").insert({ ...f, amount: Number(f.amount), ...period })), { success: "Adjustment added. Recalculate the draft run to apply it.", invalidate: [key], onDone: () => setF({ ...f, label: "", amount: "" }) });
  const del = useAction(async (id: string) => unwrap(await supabase.from("payroll_adjustments").delete().eq("id", id)), { invalidate: [key] });
  return (
    <div className="space-y-5">
      <Card title={director ? "Add bonus, arrears, advance recovery or other one-off" : "Add advance recovery or other deduction"}>
        {!director && <p className="mb-3 text-sm text-subtle">Bonuses, incentives and other earnings need Director approval: raise them under <Link to="/compensation" className="font-semibold text-primary hover:underline">Salary &amp; bonus</Link>. Once approved they appear here automatically.</p>}
        <form className="grid gap-3 md:grid-cols-6" onSubmit={(e) => { e.preventDefault(); add.mutate(undefined); }}>
          <Select label="Month" value={String(period.month)} onChange={(e) => setPeriod({ ...period, month: Number(e.target.value) })} options={MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))} />
          <Input label="Year" type="number" value={period.year} onChange={(e) => setPeriod({ ...period, year: Number(e.target.value) })} />
          <Select label="Employee" required placeholder="Choose…" value={f.employee_id} onChange={(e) => setF({ ...f, employee_id: e.target.value })} options={(emps.data ?? []).map((e) => ({ value: e.id, label: e.full_name }))} />
          <Select label="Type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} options={director ? [{ value: "earning", label: "Earning (+)" }, { value: "deduction", label: "Deduction (−)" }] : [{ value: "deduction", label: "Deduction (−)" }]} />
          <Input label="Label" required value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder={director ? "Performance bonus" : "Advance recovery"} />
          <div className="flex items-end gap-2"><Input label="Amount" type="number" step="0.01" min="0.01" required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /><Button type="submit" loading={add.isPending} aria-label="Add"><Plus className="h-4 w-4" /></Button></div>
        </form>
      </Card>
      <DataTable rows={q.data} loading={q.isLoading} rowKey={(r) => r.id} empty={<Empty title={`No adjustments for ${MONTHS[period.month - 1]} ${period.year}`} />} columns={[
        { key: "e", header: "Employee", cell: (r) => empName(emps.data, r.employee_id) },
        { key: "t", header: "Type", cell: (r) => <Badge value={r.type === "earning" ? "approved" : "rejected"} label={r.type} /> },
        { key: "l", header: "Label", cell: (r) => r.label },
        { key: "a", header: "Amount", cell: (r) => fmtMoney(r.amount) },
        { key: "x", header: "", className: "text-right", cell: (r) => (r.type === "earning" && !director) ? null : <button aria-label="Delete" className="inline-flex h-11 w-11 items-center justify-center text-red-600" onClick={() => del.mutate(r.id)}><Trash2 className="h-4 w-4" /></button> },
      ]} />
    </div>
  );
}

function InputsBanner({ month, year }: { month: number; year: number }) {
  const q = useQuery({ queryKey: ["payroll_inputs", year, month], queryFn: () => rpc<Inputs>("payroll_inputs", { _month: month, _year: year }) });
  const sub = q.data?.submission;
  if (!q.data || q.data.payroll_status) return null;
  return (
    <div className={`mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md p-3 text-sm ${sub ? "bg-green-50 text-green-800" : "bg-amber-50 text-amber-800"}`} role="status">
      <span>{sub ? <>HR sent the {MONTHS[month - 1]} {year} inputs on {fmtDateTime(sub.submitted_at)}{sub.notes && <> · “{sub.notes}”</>}. Ready to run payroll.</> : <>HR has not sent the {MONTHS[month - 1]} {year} payroll inputs yet.</>}</span>
      <Link to="/payroll-inputs" className="font-semibold underline">View inputs</Link>
    </div>
  );
}

export default function Payroll() {
  const { is } = useAuth();
  const runner = is("super_admin", "accounts");
  const [tab, setTab] = useTabParam<"runs" | "adjustments">("runs");
  const [open, setOpen] = useState<Run | null>(null);
  const [gen, setGen] = useState(false);
  const now = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const [period, setPeriod] = useState({ month: prev.getMonth() + 1, year: prev.getFullYear() });
  const runs = useQuery({ queryKey: ["payroll", "runs"], queryFn: async () => unwrap(await supabase.from("payroll_runs").select("*").order("year", { ascending: false }).order("month", { ascending: false })) as Run[] });
  const generate = useAction(async () => {
    const r = await rpc<{ payroll_run_id: string; payslips_generated: number; skipped: unknown }>("generate_payroll", { _month: period.month, _year: period.year });
    const run = unwrap(await supabase.from("payroll_runs").select("*").eq("id", r.payroll_run_id).single()) as Run;
    return { run, count: r.payslips_generated };
  }, { success: (r) => `Draft payroll generated: ${r.count} payslips`, invalidate: [["payroll"]], onDone: (r) => { setGen(false); setOpen(r.run); } });
  const del = useAction(async (id: string) => unwrap(await supabase.from("payroll_runs").delete().eq("id", id)), { success: "Draft deleted", invalidate: [["payroll"]] });

  if (open) {
    const fresh = runs.data?.find((r) => r.id === open.id) ?? open;
    return <RunDetail run={fresh} onBack={() => setOpen(null)} />;
  }
  return (
    <div>
      <PageHeader title="Payroll" subtitle="Generate → review → submit → Director approves → PDFs → record payment. LOP, late marks, PF/ESIC and approved claims are applied automatically."
        actions={runner ? <Button onClick={() => setGen(true)}><Plus className="h-4 w-4" /> Run payroll</Button> : <Link to="/payroll-inputs"><Button>Prepare payroll inputs</Button></Link>} />
      {runner ? <InputsBanner month={prev.getMonth() + 1} year={prev.getFullYear()} />
        : <p className="mb-4 rounded-md bg-surface p-3 text-sm text-muted">Accounts runs payroll and the Director approves it. HR prepares and sends the monthly inputs.</p>}
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "runs", label: "Payroll runs" }, { id: "adjustments", label: "Adjustments" }]} />
      {tab === "runs" ? (
        <DataTable rows={runs.data} loading={runs.isLoading} rowKey={(r) => r.id} onRowClick={setOpen} empty={<Empty title="No payroll runs yet" />} columns={[
          { key: "m", header: "Month", cell: (r) => <b>{MONTHS[r.month - 1]} {r.year}</b> },
          { key: "s", header: "Status", cell: (r) => <span className="flex flex-wrap gap-1"><Badge value={r.status} />{r.status === "draft" && r.submitted_at && (!r.generated_at || r.submitted_at >= r.generated_at) && <Badge value="pending" label="Awaiting Director" />}</span> },
          { key: "c", header: "Employees", cell: (r) => r.employee_count },
          { key: "g", header: "Gross", cell: (r) => fmtMoney(r.total_gross) },
          { key: "n", header: "Net payout", cell: (r) => <b>{fmtMoney(r.total_net)}</b> },
          { key: "e", header: "Employer cost", cell: (r) => fmtMoney(r.total_employer_cost) },
          { key: "x", header: "", className: "text-right", cell: (r) => r.status === "draft" && runner ? <button aria-label="Delete draft" className="inline-flex h-11 w-11 items-center justify-center text-red-600" onClick={(e) => { e.stopPropagation(); if (confirm("Delete this draft run?")) del.mutate(r.id); }}><Trash2 className="h-4 w-4" /></button> : null },
        ]} />
      ) : <Adjustments />}
      <Modal open={gen} onClose={() => setGen(false)} title="Run payroll">
        <form className="grid gap-4 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); generate.mutate(undefined); }}>
          <Select label="Month" value={String(period.month)} onChange={(e) => setPeriod({ ...period, month: Number(e.target.value) })} options={MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))} />
          <Input label="Year" type="number" value={period.year} onChange={(e) => setPeriod({ ...period, year: Number(e.target.value) })} />
          <p className="text-xs text-subtle md:col-span-2">Running it again for the same month recalculates the draft. Approved runs must be reopened first.</p>
          <div className="flex justify-end gap-2 md:col-span-2"><Button type="button" variant="ghost" onClick={() => setGen(false)}>Cancel</Button><Button type="submit" loading={generate.isPending}>Generate draft</Button></div>
        </form>
      </Modal>
    </div>
  );
}
