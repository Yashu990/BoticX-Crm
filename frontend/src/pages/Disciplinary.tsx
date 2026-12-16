import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Paperclip, Plus } from "lucide-react";
import { openSignedFile, rpc, supabase, unwrap, uploadFile } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useAction, useEmployees } from "../lib/data";
import { fmtDate, fmtDateTime, todayISO } from "../lib/format";
import { Badge, Button, Card, DataTable, Input, Modal, PageHeader, Select, Spinner, Tabs, Textarea } from "../components/ui";

export const KINDS = [
  { value: "verbal_warning", label: "Verbal warning" }, { value: "written_warning", label: "Written warning" },
  { value: "show_cause_notice", label: "Show-cause notice" }, { value: "final_warning", label: "Final warning" },
  { value: "suspension", label: "Suspension" }, { value: "performance_notice", label: "Performance notice" }, { value: "other", label: "Other" },
];
const kindLabel = (k: string) => KINDS.find((x) => x.value === k)?.label ?? k;

export interface Rec {
  id: string; employee_id: string; kind: string; issued_on: string; subject: string; details: string | null; response_due: string | null;
  attachment_path: string | null; status: "open" | "closed"; outcome: string | null; closed_on: string | null;
  acknowledged_at: string | null; employee_response: string | null; employees?: { full_name: string; emp_code: string } | null;
}
const KEY = ["disciplinary"];
const INV = [KEY, ["hr_actions"]];

function RecordModal({ rec, employeeId, onClose }: { rec?: Rec; employeeId?: string; onClose: () => void }) {
  const emps = useEmployees();
  const [f, setF] = useState({
    employee_id: rec?.employee_id ?? employeeId ?? "", kind: rec?.kind ?? "written_warning", issued_on: rec?.issued_on ?? todayISO(),
    subject: rec?.subject ?? "", details: rec?.details ?? "", response_due: rec?.response_due ?? "",
  });
  const [file, setFile] = useState<File | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = useAction(async () => {
    const attachment_path = file ? await uploadFile("employee-documents", f.employee_id, file) : rec?.attachment_path ?? null;
    const row = { ...f, details: f.details || null, response_due: f.response_due || null, attachment_path };
    unwrap(rec ? await supabase.from("disciplinary_records").update(row).eq("id", rec.id) : await supabase.from("disciplinary_records").insert(row));
  }, { success: rec ? "Record updated" : "Record added", invalidate: INV, onDone: onClose });
  return (
    <Modal open title={rec ? "Edit record" : "New warning / notice"} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <Select label="Employee" required disabled={!!rec || !!employeeId} value={f.employee_id} onChange={set("employee_id")} placeholder="Choose…" options={(emps.data ?? []).map((x) => ({ value: x.id, label: `${x.full_name} (${x.emp_code})` }))} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="Type" value={f.kind} onChange={set("kind")} options={KINDS} />
          <Input label="Issued on" type="date" required value={f.issued_on} onChange={set("issued_on")} />
        </div>
        <Input label="Subject" required value={f.subject} onChange={set("subject")} placeholder="e.g. Repeated late arrival" />
        <Textarea label="Details" rows={4} value={f.details} onChange={set("details")} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Reply due by" type="date" value={f.response_due} onChange={set("response_due")} hint="Optional, for show-cause notices" />
          <div><label className="label" htmlFor="disc-file">Letter (PDF / image)</label><input id="disc-file" type="file" accept=".pdf,image/*" className="field" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
        </div>
        <p className="text-xs text-subtle">The employee can see this record and acknowledge it. Their manager cannot see it.</p>
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending}>Save</Button></div>
      </form>
    </Modal>
  );
}

function CloseModal({ rec, onClose }: { rec: Rec; onClose: () => void }) {
  const [outcome, setOutcome] = useState("");
  const save = useAction(async () => unwrap(await supabase.from("disciplinary_records").update({ status: "closed", outcome, closed_on: todayISO() }).eq("id", rec.id)),
    { success: "Case closed", invalidate: INV, onDone: onClose });
  return (
    <Modal open title={`Close case · ${rec.subject}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <Textarea label="Outcome" required rows={3} value={outcome} onChange={(e) => setOutcome(e.target.value)} placeholder="e.g. Reply accepted, no further action" />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending}>Close case</Button></div>
      </form>
    </Modal>
  );
}

function Detail({ rec }: { rec: Rec }) {
  return (
    <div className="space-y-1 text-sm">
      {rec.details && <p className="whitespace-pre-wrap text-ink">{rec.details}</p>}
      {rec.response_due && <p className="text-muted">Reply due by {fmtDate(rec.response_due)}</p>}
      {rec.attachment_path && <button className="inline-flex min-h-11 items-center gap-1 font-semibold text-primary hover:underline" onClick={() => openSignedFile("employee-documents", rec.attachment_path!)}><Paperclip className="h-4 w-4" /> Open letter</button>}
      {rec.acknowledged_at
        ? <p className="text-muted">Acknowledged {fmtDateTime(rec.acknowledged_at)}{rec.employee_response && <> · “{rec.employee_response}”</>}</p>
        : <p className="text-amber-700">Not yet acknowledged by the employee</p>}
      {rec.status === "closed" && <p className="text-muted">Closed {fmtDate(rec.closed_on)}{rec.outcome && ` · ${rec.outcome}`}</p>}
    </div>
  );
}

/** HR list. With employeeId it is the panel on an employee's profile. */
export function DisciplinaryList({ employeeId }: { employeeId?: string }) {
  const [status, setStatus] = useState<"open" | "closed" | "all">("open");
  const [edit, setEdit] = useState<Rec | "new" | null>(null);
  const [closing, setClosing] = useState<Rec | null>(null);
  const [view, setView] = useState<Rec | null>(null);
  const q = useQuery({
    queryKey: [...KEY, employeeId ?? "all"],
    queryFn: async () => {
      let s = supabase.from("disciplinary_records").select("*, employees(full_name, emp_code)").order("issued_on", { ascending: false });
      if (employeeId) s = s.eq("employee_id", employeeId);
      return unwrap(await s) as unknown as Rec[];
    },
  });
  const rows = (q.data ?? []).filter((r) => status === "all" || r.status === status);
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Tabs value={status} onChange={setStatus} tabs={[{ id: "open", label: "Open" }, { id: "closed", label: "Closed" }, { id: "all", label: "All" }]} />
        <Button onClick={() => setEdit("new")}><Plus className="h-4 w-4" /> New record</Button>
      </div>
      <DataTable rows={rows} loading={q.isLoading} rowKey={(r) => r.id} onRowClick={setView}
        empty={<p className="p-6 text-center text-subtle">No records.</p>} columns={[
          ...(employeeId ? [] : [{ key: "e", header: "Employee", cell: (r: Rec) => <div><b>{r.employees?.full_name}</b><div className="text-xs text-subtle">{r.employees?.emp_code}</div></div> }]),
          { key: "k", header: "Type", cell: (r) => kindLabel(r.kind) },
          { key: "s", header: "Subject", cell: (r) => r.subject },
          { key: "d", header: "Issued", cell: (r) => fmtDate(r.issued_on) },
          { key: "ack", header: "Acknowledged", cell: (r) => r.acknowledged_at ? <Badge value="approved" label="Yes" /> : <Badge value="pending" label="Not yet" /> },
          { key: "st", header: "Status", cell: (r) => <Badge value={r.status === "open" ? "pending" : "closed"} label={r.status === "open" ? "Open" : "Closed"} /> },
        ]} />
      {view && (
        <Modal open title={`${kindLabel(view.kind)} · ${view.subject}`} onClose={() => setView(null)}>
          <p className="mb-2 text-sm text-muted">{view.employees?.full_name} · issued {fmtDate(view.issued_on)}</p>
          <Detail rec={view} />
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            {!employeeId && <Link to={`/employees/${view.employee_id}`}><Button variant="ghost">Open profile</Button></Link>}
            <Button variant="secondary" onClick={() => { setEdit(view); setView(null); }}>Edit</Button>
            {view.status === "open" && <Button onClick={() => { setClosing(view); setView(null); }}>Close case</Button>}
          </div>
        </Modal>
      )}
      {edit && <RecordModal rec={edit === "new" ? undefined : edit} employeeId={employeeId} onClose={() => setEdit(null)} />}
      {closing && <CloseModal rec={closing} onClose={() => setClosing(null)} />}
    </div>
  );
}

/** The employee's own warnings and notices (shown on My profile). */
export function MyDisciplinary() {
  const { me } = useAuth();
  const [ack, setAck] = useState<Rec | null>(null);
  const [text, setText] = useState("");
  const q = useQuery({
    queryKey: [...KEY, "mine", me?.id], enabled: !!me,
    queryFn: async () => unwrap(await supabase.from("disciplinary_records").select("*").eq("employee_id", me!.id).order("issued_on", { ascending: false })) as Rec[],
  });
  const save = useAction(async () => rpc("acknowledge_disciplinary", { _id: ack!.id, _response: text || null }),
    { success: "Acknowledged", invalidate: [KEY], onDone: () => { setAck(null); setText(""); } });
  if (q.isLoading) return <Spinner />;
  if (!q.data?.length) return null;
  return (
    <Card title="Warnings & notices">
      <ul className="divide-y divide-line">
        {q.data.map((r) => (
          <li key={r.id} className="py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><b>{kindLabel(r.kind)}</b> · {r.subject} <span className="text-sm text-subtle">({fmtDate(r.issued_on)})</span></div>
              {!r.acknowledged_at && <Button variant="secondary" onClick={() => setAck(r)}>Acknowledge</Button>}
            </div>
            <Detail rec={r} />
          </li>
        ))}
      </ul>
      {ack && (
        <Modal open title="Acknowledge" onClose={() => setAck(null)}>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
            <p className="text-sm text-muted">You confirm you have received “{ack.subject}”. You can add your reply.</p>
            <Textarea label="Your reply (optional)" rows={4} value={text} onChange={(e) => setText(e.target.value)} />
            <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setAck(null)}>Cancel</Button><Button type="submit" loading={save.isPending}>Acknowledge</Button></div>
          </form>
        </Modal>
      )}
    </Card>
  );
}

export default function Disciplinary() {
  return (
    <div>
      <PageHeader title="Disciplinary" subtitle="Warnings, notices and disciplinary records. Visible to HR, the Director and the employee concerned." />
      <DisciplinaryList />
    </div>
  );
}
