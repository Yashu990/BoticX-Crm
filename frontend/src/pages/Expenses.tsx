import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Paperclip, Trash2 } from "lucide-react";
import { openSignedFile, supabase, unwrap, uploadFile } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useAction, useSettings } from "../lib/data";
import { fmtDate, fmtMoney, MONTHS, todayISO } from "../lib/format";
import { Badge, Button, DataTable, Empty, Input, Modal, PageHeader, Select, Textarea } from "../components/ui";

export const EXPENSE_CATEGORIES = ["Local Travel", "Outstation Travel", "Hotel", "Outstation DA", "Meals (Client)", "Mobile / Internet", "Office Supplies", "Other"];
export const VEHICLE_MODES = ["Two-wheeler", "Four-wheeler", "Cab / Public Transport", "Train / Bus / Flight"];

function ClaimModal({ onClose }: { onClose: () => void }) {
  const { me } = useAuth();
  const s = useSettings().data as Record<string, number> | undefined;
  const [f, setF] = useState({ date: todayISO(), category: "Local Travel", mode: "Two-wheeler", from_to: "", km: "", qty: "", amount: "", description: "" });
  const [file, setFile] = useState<File | null>(null);

  let limit: number | null = null;
  if (s) {
    if (f.category === "Local Travel" && f.mode === "Two-wheeler") limit = Number(f.km || 0) * s.two_wheeler_rate_per_km;
    if (f.category === "Local Travel" && f.mode === "Four-wheeler") limit = Number(f.km || 0) * s.four_wheeler_rate_per_km;
    if (f.category === "Outstation DA") limit = Number(f.qty || 1) * s.outstation_da_per_day;
    if (f.category === "Hotel") limit = Number(f.qty || 1) * s.hotel_limit_per_night;
    if (f.category === "Mobile / Internet") limit = s.mobile_internet_cap;
  }
  const travel = f.category === "Local Travel" || f.category === "Outstation Travel";
  const perDay = f.category === "Outstation DA" || f.category === "Hotel";

  const save = useAction(async () => {
    const receipt_path = file ? await uploadFile("receipts", me!.id, file) : null;
    unwrap(await supabase.from("expense_claims").insert({
      employee_id: me!.id, expense_date: f.date, category: f.category, description: f.description || null,
      from_to: travel ? f.from_to || null : null, vehicle_mode: travel ? f.mode : null,
      km: f.km ? Number(f.km) : null, quantity: f.qty ? Number(f.qty) : null, amount: Number(f.amount), receipt_path,
    }));
  }, { success: "Claim submitted", invalidate: [["expenses"]], onDone: onClose });

  return (
    <Modal open onClose={onClose} title="New reimbursement claim" wide>
      <form className="grid gap-4 md:grid-cols-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <Input label="Expense date" type="date" required max={todayISO()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} hint="Claim within 30 days" />
        <Select label="Category" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: c }))} />
        {travel ? <Select label="Mode" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })} options={VEHICLE_MODES.map((c) => ({ value: c, label: c }))} /> : <div />}
        {travel && <Input label="From → To" value={f.from_to} onChange={(e) => setF({ ...f, from_to: e.target.value })} placeholder="Office → Client site" />}
        {travel && <Input label="Kilometres" type="number" step="0.1" min="0" value={f.km} onChange={(e) => setF({ ...f, km: e.target.value })} />}
        {perDay && <Input label={f.category === "Hotel" ? "Nights" : "Days"} type="number" step="0.5" min="0" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} />}
        <Input label="Amount claimed" type="number" step="0.01" min="0.01" required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })}
          hint={limit !== null ? `Policy limit ${fmtMoney(limit)}` : undefined} />
        <Textarea className="md:col-span-3" label="Description" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        <div className="md:col-span-3">
          <label className="label" htmlFor="rcpt">Receipt / bill</label>
          <input id="rcpt" type="file" accept=".pdf,image/*" className="field" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </div>
        <p className="text-xs text-subtle md:col-span-3">Approved claims are paid with the next payroll. Amounts above the policy limit may be approved partially.</p>
        <div className="flex justify-end gap-2 md:col-span-3"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending}>Submit claim</Button></div>
      </form>
    </Modal>
  );
}

export default function Expenses() {
  const { me } = useAuth();
  const [open, setOpen] = useState(false);
  const q = useQuery({
    queryKey: ["expenses", "mine", me?.id], enabled: !!me,
    queryFn: async () => unwrap(await supabase.from("expense_claims").select("*").eq("employee_id", me!.id).order("expense_date", { ascending: false })) as any[],
  });
  const del = useAction(async (id: string) => unwrap(await supabase.from("expense_claims").delete().eq("id", id)), { success: "Claim deleted", invalidate: [["expenses"]] });

  return (
    <div>
      <PageHeader title="Reimbursements" subtitle="₹4/km two-wheeler · ₹9/km four-wheeler · DA ₹1,000/day · Hotel ₹3,000/night · Mobile ₹1,000/month"
        actions={<Button onClick={() => setOpen(true)}>New claim</Button>} />
      <DataTable rows={q.data} loading={q.isLoading} rowKey={(r) => r.id} empty={<Empty title="No claims yet" />} columns={[
        { key: "d", header: "Date", cell: (r) => fmtDate(r.expense_date) },
        { key: "c", header: "Category", cell: (r) => <div><b>{r.category}</b><div className="text-xs text-subtle">{[r.vehicle_mode, r.from_to, r.km && `${r.km} km`].filter(Boolean).join(" · ")}</div></div> },
        { key: "a", header: "Claimed", cell: (r) => <div>{fmtMoney(r.amount)}{r.policy_limit != null && Number(r.amount) > Number(r.policy_limit) && <div className="text-xs text-amber-700">Limit {fmtMoney(r.policy_limit)}</div>}</div> },
        { key: "ap", header: "Approved", cell: (r) => r.approved_amount != null ? fmtMoney(r.approved_amount) : "—" },
        { key: "s", header: "Status", cell: (r) => <div><Badge value={r.status} />{r.late_submission && <div className="text-xs text-amber-700">Late submission</div>}{r.review_note && <div className="text-xs text-subtle">{r.review_note}</div>}</div> },
        { key: "p", header: "Payout", cell: (r) => r.pay_month ? `${MONTHS[r.pay_month - 1].slice(0, 3)} ${r.pay_year}` : "—" },
        { key: "x", header: "", className: "text-right", cell: (r) => (
          <div className="flex justify-end gap-1">
            {r.receipt_path && <button aria-label="Receipt" className="flex h-11 w-11 items-center justify-center rounded-md text-primary hover:bg-surface" onClick={() => openSignedFile("receipts", r.receipt_path)}><Paperclip className="h-4 w-4" /></button>}
            {r.status === "pending" && <button aria-label="Delete" className="flex h-11 w-11 items-center justify-center rounded-md text-red-600 hover:bg-red-50" onClick={() => confirm("Delete this claim?") && del.mutate(r.id)}><Trash2 className="h-4 w-4" /></button>}
          </div>) },
      ]} />
      {open && <ClaimModal onClose={() => setOpen(false)} />}
    </div>
  );
}
