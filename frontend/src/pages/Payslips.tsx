import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Eye } from "lucide-react";
import { openSignedFile, supabase, unwrap } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useToast } from "../components/ui";
import { fmtMoney, MONTHS } from "../lib/format";
import { Button, DataTable, Empty, Modal, PageHeader } from "../components/ui";

export interface Payslip {
  id: string; employee_id: string; payroll_run_id: string; month: number; year: number; currency: string;
  total_days: number; working_days: number; paid_days: number; lop_days: number; late_marks: number;
  employee_snapshot: Record<string, string | null>;
  earnings: { code: string; label: string; amount: number }[];
  deductions: { code: string; label: string; amount: number }[];
  employer_contributions: { code: string; label: string; amount: number }[];
  gross_earnings: number; total_deductions: number; reimbursements: number; net_pay: number; employer_cost: number;
  pdf_path: string | null;
}

export function PayslipView({ slip }: { slip: Payslip }) {
  const c = slip.currency;
  const s = slip.employee_snapshot ?? {};
  const Line = ({ label, amount }: { label: string; amount: number }) => (
    <div className="flex justify-between py-1"><span>{label}</span><span className="tabular-nums">{fmtMoney(amount, c)}</span></div>
  );
  return (
    <div className="space-y-4 text-sm">
      <div className="grid grid-cols-2 gap-2 rounded-md bg-surface p-3 md:grid-cols-4">
        {[["Name", s.name], ["Code", s.emp_code], ["Designation", s.designation], ["Department", s.department],
          ["Days in month", slip.total_days], ["Paid days", slip.paid_days], ["LOP days", slip.lop_days], ["Late marks", slip.late_marks]].map(([k, v]) => (
          <div key={String(k)}><div className="text-xs text-subtle">{k}</div><div className="font-semibold">{v ?? "—"}</div></div>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <h3 className="mb-1 font-bold text-accent">Earnings</h3>
          {slip.earnings.map((e) => <Line key={e.code} {...e} />)}
          <div className="mt-1 flex justify-between border-t border-line-strong pt-1 font-bold"><span>Gross</span><span>{fmtMoney(slip.gross_earnings, c)}</span></div>
        </div>
        <div>
          <h3 className="mb-1 font-bold text-accent">Deductions</h3>
          {slip.deductions.length ? slip.deductions.map((e) => <Line key={e.code} {...e} />) : <p className="py-1 text-subtle">None</p>}
          <div className="mt-1 flex justify-between border-t border-line-strong pt-1 font-bold"><span>Total</span><span>{fmtMoney(slip.total_deductions, c)}</span></div>
        </div>
      </div>
      {Number(slip.reimbursements) > 0 && <div className="flex justify-between rounded-md bg-surface p-3"><span>Reimbursements (added to net pay)</span><b>{fmtMoney(slip.reimbursements, c)}</b></div>}
      <div className="flex items-center justify-between rounded-md bg-primary p-4 text-white">
        <span className="font-semibold">Net pay</span><span className="text-2xl font-bold">{fmtMoney(slip.net_pay, c)}</span>
      </div>
      {slip.employer_contributions?.length > 0 && (
        <p className="text-xs text-subtle">Employer contributions (not deducted from you): {slip.employer_contributions.map((e) => `${e.label} ${fmtMoney(e.amount, c)}`).join(" · ")}</p>
      )}
    </div>
  );
}

export default function Payslips() {
  const { me } = useAuth();
  const toast = useToast();
  const [view, setView] = useState<Payslip | null>(null);
  const q = useQuery({
    queryKey: ["payslips", "mine", me?.id], enabled: !!me,
    queryFn: async () => unwrap(await supabase.from("payslips").select("*").eq("employee_id", me!.id).order("year", { ascending: false }).order("month", { ascending: false })) as Payslip[],
  });
  const download = (p: Payslip) => p.pdf_path ? openSignedFile("payslips", p.pdf_path).catch(toast.err) : toast.err(new Error("The PDF isn't ready yet. Ask HR / Accounts to generate it."));

  return (
    <div>
      <PageHeader title="Payslips" subtitle="Salary is credited by the 7th of the following month" />
      <DataTable rows={q.data} loading={q.isLoading} rowKey={(r) => r.id} empty={<Empty title="No payslips yet" hint="Payslips appear here once payroll is approved." />} columns={[
        { key: "m", header: "Month", cell: (r) => <b>{MONTHS[r.month - 1]} {r.year}</b> },
        { key: "p", header: "Paid days", cell: (r) => `${Number(r.paid_days)} / ${Number(r.total_days)}` },
        { key: "g", header: "Gross", cell: (r) => fmtMoney(r.gross_earnings, r.currency) },
        { key: "d", header: "Deductions", cell: (r) => fmtMoney(r.total_deductions, r.currency) },
        { key: "n", header: "Net pay", cell: (r) => <b>{fmtMoney(r.net_pay, r.currency)}</b> },
        { key: "a", header: "", className: "text-right", cell: (r) => (
          <div className="flex justify-end gap-1">
            <Button variant="ghost" onClick={() => setView(r)}><Eye className="h-4 w-4" /> View</Button>
            <Button variant="secondary" onClick={() => download(r)}><Download className="h-4 w-4" /> PDF</Button>
          </div>) },
      ]} />
      <Modal open={!!view} onClose={() => setView(null)} title={view ? `Payslip · ${MONTHS[view.month - 1]} ${view.year}` : ""} wide>
        {view && <PayslipView slip={view} />}
      </Modal>
    </div>
  );
}
