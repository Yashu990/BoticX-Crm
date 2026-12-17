import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { rpc, supabase, unwrap } from "../lib/supabase";
import { useAction, useEmployees, empName } from "../lib/data";
import { fmtDate, todayISO } from "../lib/format";
import { Button, DataTable, Empty, Input, Modal, PageHeader, Select, Tabs } from "../components/ui";
import { CrudTable } from "../components/CrudTable";
import { printLetter } from "./EmployeeDetail";

const PLACEHOLDERS = "letter_date, company_name, legal_name, company_address, signatory_name, signatory_designation, employee_name, emp_code, designation, department, date_of_joining, work_location, reporting_manager, annual_ctc, last_working_day, confirmation_date, probation_months, notice_days_probation, notice_days_confirmed, office_hours, salary_pay_day";

export function IssueLetterModal({ employeeId, onClose }: { employeeId?: string; onClose: () => void }) {
  const emps = useEmployees(true);
  const templates = useQuery({ queryKey: ["letter_templates"], queryFn: async () => unwrap(await supabase.from("letter_templates").select("code, title").order("sort_order")) as { code: string; title: string }[] });
  const [f, setF] = useState({ emp: employeeId ?? "", code: "", date: todayISO() });
  const [preview, setPreview] = useState<{ subject: string; body: string } | null>(null);
  const render = useAction(() => rpc<{ subject: string; body: string }>("render_letter", { _code: f.code, _employee_id: f.emp, _letter_date: f.date }), { onDone: setPreview });
  const issue = useAction(() => rpc<{ content: string }>("issue_letter", { _code: f.code, _employee_id: f.emp, _letter_date: f.date }),
    { success: "Letter issued and saved to the employee's record", invalidate: [["letters"]], onDone: (r) => { printLetter(r.content); onClose(); } });

  return (
    <Modal open onClose={onClose} title="Issue letter" wide>
      <div className="grid gap-4 md:grid-cols-4">
        {!employeeId && <Select className="md:col-span-2" label="Employee" required placeholder="Choose…" value={f.emp} onChange={(e) => { setF({ ...f, emp: e.target.value }); setPreview(null); }} options={(emps.data ?? []).map((e) => ({ value: e.id, label: `${e.full_name} (${e.emp_code})` }))} />}
        <Select label="Letter" required placeholder="Choose…" value={f.code} onChange={(e) => { setF({ ...f, code: e.target.value }); setPreview(null); }} options={(templates.data ?? []).map((t) => ({ value: t.code, label: t.title }))} />
        <Input label="Letter date" type="date" value={f.date} onChange={(e) => { setF({ ...f, date: e.target.value }); setPreview(null); }} />
      </div>
      {preview ? (
        <div className="mt-4 max-h-[50vh] overflow-y-auto rounded-md border border-line-strong p-4">
          {preview.subject && <p className="mb-2 font-bold">{preview.subject}</p>}
          <pre className="whitespace-pre-wrap font-sans text-sm">{preview.body}</pre>
        </div>
      ) : <p className="mt-4 text-sm text-subtle">Preview the letter to check every detail. Anything in [brackets] is missing from the employee's record or company settings.</p>}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" disabled={!f.emp || !f.code} loading={render.isPending} onClick={() => render.mutate(undefined)}>Preview</Button>
        <Button disabled={!preview} loading={issue.isPending} onClick={() => issue.mutate(undefined)}>Issue & print</Button>
      </div>
    </Modal>
  );
}

export default function Letters({ embedded = false }: { embedded?: boolean }) {
  const [tab, setTab] = useState<"issued" | "templates">(embedded ? "templates" : "issued");
  const [issue, setIssue] = useState(false);
  const [view, setView] = useState<any>(null);
  const emps = useEmployees(true);
  const q = useQuery({ queryKey: ["letters", "all"], enabled: tab === "issued", queryFn: async () => unwrap(await supabase.from("issued_letters").select("*, letter_templates(title)").order("created_at", { ascending: false }).limit(300)) as any[] });

  return (
    <div>
      {embedded ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <Tabs value={tab} onChange={setTab} tabs={[{ id: "templates", label: "Letter templates" }, { id: "issued", label: "Issued letters" }]} />
          <Button variant="secondary" onClick={() => setIssue(true)}><Plus className="h-4 w-4" /> Issue letter</Button>
        </div>
      ) : <>
        <PageHeader title="Letters" subtitle="Offer, appointment, NDA, confirmation and relieving letters filled from employee data"
          actions={<Button onClick={() => setIssue(true)}><Plus className="h-4 w-4" /> Issue letter</Button>} />
        <Tabs value={tab} onChange={setTab} tabs={[{ id: "issued", label: "Issued letters" }, { id: "templates", label: "Templates" }]} />
      </>}
      {tab === "issued" ? (
        <DataTable rows={q.data} loading={q.isLoading} rowKey={(r) => r.id} onRowClick={setView} empty={<Empty title="No letters issued yet" />} columns={[
          { key: "e", header: "Employee", cell: (r) => <b>{empName(emps.data, r.employee_id)}</b> },
          { key: "t", header: "Letter", cell: (r) => r.letter_templates?.title ?? r.template_code },
          { key: "d", header: "Letter date", cell: (r) => fmtDate(r.letter_date) },
          { key: "c", header: "Issued on", cell: (r) => fmtDate(r.created_at) },
        ]} />
      ) : (
        <>
          <p className="mb-3 text-sm text-subtle">Use <code className="rounded bg-surface px-1">{"{{placeholder}}"}</code> in the body. Available: {PLACEHOLDERS}.</p>
          <CrudTable table="letter_templates" pk="code" order="sort_order" title="template" canEdit
            columns={[
              { key: "c", header: "Code", cell: (r) => <b>{String(r.code)}</b> },
              { key: "t", header: "Title", cell: (r) => String(r.title) },
              { key: "s", header: "Subject", cell: (r) => String(r.subject ?? "—") },
            ]}
            fields={[
              { name: "title", label: "Title", required: true },
              { name: "subject", label: "Subject" },
              { name: "sort_order", label: "Order", type: "number" },
              { name: "body", label: "Body", type: "textarea", required: true },
            ]} />
        </>
      )}
      <Modal open={!!view} onClose={() => setView(null)} title={view?.letter_templates?.title ?? "Letter"} wide>
        {view && <><pre className="max-h-[60vh] overflow-y-auto whitespace-pre-wrap font-sans text-sm">{view.content}</pre><div className="mt-4 flex justify-end"><Button variant="secondary" onClick={() => printLetter(view.content)}>Print / Save as PDF</Button></div></>}
      </Modal>
      {issue && <IssueLetterModal onClose={() => setIssue(false)} />}
    </div>
  );
}

