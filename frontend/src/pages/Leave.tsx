import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Paperclip } from "lucide-react";
import { endOfMonth, format } from "date-fns";
import { openSignedFile, rpc, supabase, unwrap, uploadFile } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useAction, useEmployees, useLeaveTypes } from "../lib/data";
import { fmtDate, todayISO } from "../lib/format";
import { Badge, Button, Card, Checkbox, DataTable, Empty, Input, Modal, PageHeader, Select, Tabs, Textarea } from "../components/ui";
import { useSummary } from "./Dashboard";

function ApplyModal({ onClose }: { onClose: () => void }) {
  const { me, isHr } = useAuth();
  const types = useLeaveTypes();
  const emps = useEmployees();
  const [f, setF] = useState({ type: "", start: todayISO(), end: todayISO(), half: false, session: "first_half", reason: "", employee: "" });
  const [file, setFile] = useState<File | null>(null);
  const t = types.data?.find((x) => x.id === f.type);

  const save = useAction(async () => {
    const target = f.employee || me!.id;
    const path = file ? await uploadFile("employee-documents", target, file) : null;
    return rpc("apply_leave", {
      _leave_type_id: f.type, _start_date: f.start, _end_date: f.half ? f.start : f.end, _reason: f.reason || null,
      _is_half_day: f.half, _half_day_session: f.half ? f.session : null,
      _employee_id: f.employee || null, _attachment_path: path,
    });
  }, { success: "Leave applied", invalidate: [["leave"], ["dashboard_summary"]], onDone: onClose });

  return (
    <Modal open onClose={onClose} title="Apply for leave">
      <form className="grid gap-4 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        {isHr && (
          <Select className="md:col-span-2" label="Employee" placeholder="Myself" value={f.employee} onChange={(e) => setF({ ...f, employee: e.target.value })}
            options={(emps.data ?? []).filter((e) => e.id !== me?.id).map((e) => ({ value: e.id, label: `${e.full_name} (${e.emp_code})` }))}
            hint="HR can apply on someone's behalf; notice rules are skipped." />
        )}
        <Select className="md:col-span-2" label="Leave type" required placeholder="Choose…" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}
          options={(types.data ?? []).filter((x) => x.is_active).map((x) => ({ value: x.id, label: `${x.name} (${x.code})` }))} />
        <Input label="From" type="date" required value={f.start} onChange={(e) => setF({ ...f, start: e.target.value, end: e.target.value > f.end ? e.target.value : f.end })} />
        <Input label="To" type="date" required disabled={f.half} min={f.start} value={f.half ? f.start : f.end} onChange={(e) => setF({ ...f, end: e.target.value })} />
        {(t?.allow_half_day ?? true) && (
          <div className="flex items-center gap-4 md:col-span-2">
            <Checkbox label="Half day" checked={f.half} onChange={(v) => setF({ ...f, half: v })} />
            {f.half && <Select label="Session" value={f.session} onChange={(e) => setF({ ...f, session: e.target.value })} options={[{ value: "first_half", label: "First half" }, { value: "second_half", label: "Second half" }]} />}
          </div>
        )}
        <Textarea className="md:col-span-2" label="Reason" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
        <div className="md:col-span-2">
          <label className="label" htmlFor="leave-doc">Supporting document</label>
          <input id="leave-doc" type="file" accept=".pdf,image/*" className="field" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          {t?.certificate_after_days != null && <p className="mt-1 text-xs text-subtle">A medical certificate is needed for more than {Number(t.certificate_after_days)} days. You can also attach it later.</p>}
        </div>
        <p className="text-xs text-subtle md:col-span-2">CL: max 3 days in a row, 1 day notice, can't combine with EL. EL: 7 days notice for 3+ days, after confirmation only.</p>
        <div className="flex justify-end gap-2 md:col-span-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending}>Apply</Button></div>
      </form>
    </Modal>
  );
}

function CompOffModal({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ date: todayISO(), reason: "" });
  const save = useAction(() => rpc("request_comp_off", { _work_date: f.date, _reason: f.reason || null }),
    { success: "Comp off requested", invalidate: [["comp_off"]], onDone: onClose });
  return (
    <Modal open onClose={onClose} title="Request comp off">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <Input label="Date you worked" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} hint="A holiday or weekly off. Credit is valid for 30 days." />
        <Textarea label="What did you work on?" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending}>Submit</Button></div>
      </form>
    </Modal>
  );
}

function AllLeave() {
  const types = useLeaveTypes();
  const [status, setStatus] = useState("pending");
  const [month, setMonth] = useState("");
  const [search, setSearch] = useState("");
  const [decide, setDecide] = useState<{ row: any; approve: boolean } | null>(null);
  const [note, setNote] = useState("");
  const q = useQuery({
    queryKey: ["leave", "all", status, month],
    queryFn: async () => {
      let s = supabase.from("leave_requests").select("*, employees!leave_requests_employee_id_fkey(full_name, emp_code)").order("start_date", { ascending: false }).limit(500);
      if (status) s = s.eq("status", status);
      if (month) s = s.lte("start_date", format(endOfMonth(new Date(`${month}-01T00:00`)), "yyyy-MM-dd")).gte("end_date", `${month}-01`);
      return unwrap(await s) as any[];
    },
  });
  const review = useAction(() => rpc("review_leave", { _request_id: decide!.row.id, _approve: decide!.approve, _note: note || null }),
    { success: () => (decide?.approve ? "Leave approved" : "Leave rejected"), invalidate: [["leave"], ["hr_actions"], ["dashboard_summary"], ["overview_dashboard"]], onDone: () => { setDecide(null); setNote(""); } });
  const t = search.trim().toLowerCase();
  const rows = (q.data ?? []).filter((r) => !t || `${r.employees?.full_name} ${r.employees?.emp_code}`.toLowerCase().includes(t));
  const typeName = (id: string) => types.data?.find((x) => x.id === id)?.code ?? "";
  return (
    <div>
      <div className="mb-3 grid gap-3 sm:grid-cols-[1fr_180px_180px]">
        <Input label="Search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Employee name or code" />
        <Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: "", label: "All" }, ...["pending", "approved", "rejected", "cancelled"].map((x) => ({ value: x, label: x[0].toUpperCase() + x.slice(1) }))]} />
        <Input label="Month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
      </div>
      <DataTable rows={rows} loading={q.isLoading} rowKey={(r) => r.id} empty={<Empty title="No leave requests match" />} columns={[
        { key: "e", header: "Employee", cell: (r) => <div><b>{r.employees?.full_name}</b><div className="text-xs text-subtle">{r.employees?.emp_code}</div></div> },
        { key: "t", header: "Type", cell: (r) => <b>{typeName(r.leave_type_id)}</b> },
        { key: "d", header: "Dates", cell: (r) => r.start_date === r.end_date ? fmtDate(r.start_date) : `${fmtDate(r.start_date, "dd MMM")} – ${fmtDate(r.end_date)}` },
        { key: "n", header: "Days", cell: (r) => Number(r.days) },
        { key: "r", header: "Reason", cell: (r) => <span className="line-clamp-2 max-w-xs">{r.reason ?? "—"}</span> },
        { key: "doc", header: "Document", cell: (r) => r.attachment_path ? <button className="inline-flex min-h-11 items-center gap-1 text-primary hover:underline" onClick={() => openSignedFile("employee-documents", r.attachment_path)}><Paperclip className="h-4 w-4" /> View</button> : r.document_required ? <span className="text-amber-700">Missing</span> : "—" },
        { key: "s", header: "Status", cell: (r) => <div><Badge value={r.status} />{r.review_note && <div className="mt-1 text-xs text-subtle">{r.review_note}</div>}</div> },
        { key: "a", header: "", cell: (r) => r.status === "pending" ? <div className="flex gap-1"><Button onClick={() => setDecide({ row: r, approve: true })}>Approve</Button><Button variant="ghost" onClick={() => setDecide({ row: r, approve: false })}>Reject</Button></div> : null },
      ]} />
      {decide && (
        <Modal open title={`${decide.approve ? "Approve" : "Reject"} leave · ${decide.row.employees?.full_name}`} onClose={() => setDecide(null)}>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); review.mutate(undefined); }}>
            <p className="text-sm text-muted">{typeName(decide.row.leave_type_id)} · {fmtDate(decide.row.start_date)} – {fmtDate(decide.row.end_date)} · {Number(decide.row.days)} day(s)</p>
            <Textarea label={decide.approve ? "Note (optional)" : "Reason for rejecting"} required={!decide.approve} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setDecide(null)}>Cancel</Button><Button type="submit" variant={decide.approve ? "primary" : "danger"} loading={review.isPending}>{decide.approve ? "Approve" : "Reject"}</Button></div>
          </form>
        </Modal>
      )}
    </div>
  );
}

export default function Leave() {
  const { me, isHr } = useAuth();
  const [tab, setTab] = useState<"requests" | "compoff" | "holidays" | "all">(isHr ? "all" : "requests");
  const [apply, setApply] = useState(false);
  const [comp, setComp] = useState(false);
  const types = useLeaveTypes();
  const summary = useSummary();
  const typeName = (id: string) => types.data?.find((t) => t.id === id)?.code ?? "";

  const reqs = useQuery({
    queryKey: ["leave", "mine", me?.id], enabled: !!me,
    queryFn: async () => unwrap(await supabase.from("leave_requests").select("*").eq("employee_id", me!.id).order("start_date", { ascending: false })) as any[],
  });
  const comps = useQuery({
    queryKey: ["comp_off", "mine", me?.id], enabled: !!me && tab === "compoff",
    queryFn: async () => unwrap(await supabase.from("comp_off_credits").select("*").eq("employee_id", me!.id).order("work_date", { ascending: false })) as any[],
  });
  const holidays = useQuery({
    queryKey: ["holidays", "year"], enabled: tab === "holidays",
    queryFn: async () => {
      const y = new Date().getFullYear();
      return unwrap(await supabase.from("holidays").select("*, regions(code)").gte("holiday_date", `${y}-01-01`).lte("holiday_date", `${y + 1}-12-31`).order("holiday_date")) as any[];
    },
  });

  const cancel = useAction((id: string) => rpc("cancel_leave", { _request_id: id }), { success: "Leave cancelled", invalidate: [["leave"], ["dashboard_summary"]] });
  const attach = useAction(async ({ id, file }: { id: string; file: File }) => {
    const path = await uploadFile("employee-documents", me!.id, file);
    return rpc("attach_leave_document", { _request_id: id, _path: path });
  }, { success: "Document attached", invalidate: [["leave"]] });

  const balances = summary.data?.my_leave_balances ?? [];

  return (
    <div>
      <PageHeader title="Leave" subtitle={isHr ? "Everyone's leave, plus your own" : "Apply, track and cancel your leave"}
        actions={<><Button variant="secondary" onClick={() => setComp(true)}>Request comp off</Button><Button onClick={() => setApply(true)}>Apply leave</Button></>} />

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-7">
        {balances.map((b) => (
          <div key={b.leave_type_id} className="rounded-lg bg-white p-4 shadow-card">
            <div className="text-xs font-semibold text-subtle">{b.code}</div>
            <div className="text-2xl font-bold text-primary">{Number(b.available)}</div>
            <div className="text-xs text-subtle">{b.name} · used {Number(b.used)}</div>
          </div>
        ))}
        {summary.data && (
          <div className="rounded-lg bg-white p-4 shadow-card">
            <div className="text-xs font-semibold text-subtle">CO</div>
            <div className="text-2xl font-bold text-primary">{summary.data.my_comp_off_available}</div>
            <div className="text-xs text-subtle">Comp off available</div>
          </div>
        )}
      </div>

      <Tabs value={tab} onChange={setTab} tabs={[...(isHr ? [{ id: "all" as const, label: "All employees" }] : []), { id: "requests", label: "My requests" }, { id: "compoff", label: "Comp off" }, { id: "holidays", label: "Holiday calendar" }]} />

      {tab === "all" && <AllLeave />}

      {tab === "requests" && (
        <DataTable rows={reqs.data} loading={reqs.isLoading} rowKey={(r) => r.id} empty={<Empty title="No leave requests yet" />} columns={[
          { key: "t", header: "Type", cell: (r) => <b>{typeName(r.leave_type_id)}</b> },
          { key: "d", header: "Dates", cell: (r) => r.start_date === r.end_date ? fmtDate(r.start_date) : `${fmtDate(r.start_date, "dd MMM")} – ${fmtDate(r.end_date)}` },
          { key: "n", header: "Days", cell: (r) => <>{Number(r.days)}{r.is_half_day && <span className="text-xs text-subtle"> ({r.half_day_session === "first_half" ? "1st" : "2nd"} half)</span>}</> },
          { key: "r", header: "Reason", cell: (r) => <span className="line-clamp-2 max-w-xs">{r.reason ?? "—"}</span> },
          { key: "s", header: "Status", cell: (r) => <div><Badge value={r.status} />{r.review_note && <div className="mt-1 text-xs text-subtle">{r.review_note}</div>}</div> },
          { key: "doc", header: "Document", cell: (r) => r.attachment_path
              ? <button className="inline-flex min-h-11 items-center gap-1 text-primary hover:underline" onClick={() => openSignedFile("employee-documents", r.attachment_path)}><Paperclip className="h-4 w-4" /> View</button>
              : r.document_required && r.status !== "cancelled"
                ? <label className="inline-flex min-h-11 cursor-pointer items-center gap-1 text-amber-700 hover:underline"><Paperclip className="h-4 w-4" /> Attach certificate
                    <input type="file" className="sr-only" accept=".pdf,image/*" onChange={(e) => e.target.files?.[0] && attach.mutate({ id: r.id, file: e.target.files[0] })} /></label>
                : "—" },
          { key: "a", header: "", cell: (r) => ["pending", "approved"].includes(r.status) && r.start_date >= todayISO()
              ? <Button variant="ghost" onClick={() => confirm("Cancel this leave?") && cancel.mutate(r.id)}>Cancel</Button> : null },
        ]} />
      )}

      {tab === "compoff" && (
        <DataTable rows={comps.data} loading={comps.isLoading} rowKey={(r) => r.id} empty={<Empty title="No comp off requests" hint="Worked on a holiday or weekly off? Request a comp off credit." />} columns={[
          { key: "d", header: "Worked on", cell: (r) => fmtDate(r.work_date) },
          { key: "r", header: "Reason", cell: (r) => r.reason ?? "—" },
          { key: "s", header: "Status", cell: (r) => <Badge value={r.used_leave_request_id ? "closed" : r.status} label={r.used_leave_request_id ? "Used" : undefined} /> },
          { key: "e", header: "Expires", cell: (r) => fmtDate(r.expires_on) },
        ]} />
      )}

      {tab === "holidays" && (
        <Card>
          {holidays.data?.length ? (
            <ul className="divide-y divide-line">
              {holidays.data.filter((h) => !h.region_id || h.region_id === me?.region_id).map((h) => (
                <li key={h.id} className={`flex items-center justify-between py-2 ${h.holiday_date < todayISO() ? "text-subtle" : ""}`}>
                  <span>{h.name}{h.is_optional && <span className="ml-1 text-xs">(optional)</span>}</span>
                  <span className="text-sm">{fmtDate(h.holiday_date, "EEE, dd MMM yyyy")} <span className="ml-2 text-xs text-subtle">{h.regions?.code ?? "All"}</span></span>
                </li>
              ))}
            </ul>
          ) : <Empty title="No holidays" />}
        </Card>
      )}

      {apply && <ApplyModal onClose={() => setApply(false)} />}
      {comp && <CompOffModal onClose={() => setComp(false)} />}
    </div>
  );
}
