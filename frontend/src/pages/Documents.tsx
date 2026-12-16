import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Paperclip, Upload } from "lucide-react";
import { openSignedFile, supabase, unwrap, uploadFile } from "../lib/supabase";
import { useAction, useEmployees } from "../lib/data";
import { fmtDate } from "../lib/format";
import { Badge, Button, DataTable, Input, Modal, PageHeader, Select, Tabs } from "../components/ui";
import { DOC_TYPES } from "../components/EmployeePanels";

interface Doc { id: string; employee_id: string; doc_type: string; title: string | null; file_path: string; verified: boolean; created_at: string; employees: { full_name: string; emp_code: string } | null }

function UploadModal({ onClose }: { onClose: () => void }) {
  const emps = useEmployees();
  const [emp, setEmp] = useState("");
  const [docType, setDocType] = useState("offer_signed");
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const save = useAction(async () => {
    const path = await uploadFile("employee-documents", emp, file!);
    unwrap(await supabase.from("employee_documents").insert({ employee_id: emp, doc_type: docType, title: title || null, file_path: path, verified: true }));
  }, { success: "Document uploaded", invalidate: [["all-documents"], ["documents"], ["hr_actions"]], onDone: onClose });
  return (
    <Modal open title="Upload document" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <Select label="Employee" required value={emp} onChange={(e) => setEmp(e.target.value)} placeholder="Choose…" options={(emps.data ?? []).map((x) => ({ value: x.id, label: `${x.full_name} (${x.emp_code})` }))} />
        <Select label="Type" value={docType} onChange={(e) => setDocType(e.target.value)} options={DOC_TYPES.map((d) => ({ value: d, label: d.replace(/_/g, " ") }))} />
        <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Offer letter signed copy" />
        <div><label className="label" htmlFor="doc-file">File (PDF / image, 10 MB)</label><input id="doc-file" type="file" required accept=".pdf,image/*" className="field" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
        <p className="text-xs text-subtle">Uploaded by HR, so it is marked verified. Offer and appointment letters generated in the app are under Letters.</p>
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!emp || !file} loading={save.isPending}><Upload className="h-4 w-4" /> Upload</Button></div>
      </form>
    </Modal>
  );
}

export default function Documents() {
  const [tab, setTab] = useState<"pending" | "all">("pending");
  const [type, setType] = useState("");
  const [search, setSearch] = useState("");
  const [up, setUp] = useState(false);
  const q = useQuery({
    queryKey: ["all-documents"],
    queryFn: async () => unwrap(await supabase.from("employee_documents").select("*, employees(full_name, emp_code)").order("created_at", { ascending: false })) as unknown as Doc[],
  });
  const verify = useAction(async ({ id, v }: { id: string; v: boolean }) => unwrap(await supabase.from("employee_documents").update({ verified: v }).eq("id", id)),
    { invalidate: [["all-documents"], ["documents"], ["hr_actions"]] });

  const s = search.trim().toLowerCase();
  const rows = (q.data ?? []).filter((d) => (tab === "all" || !d.verified) && (!type || d.doc_type === type)
    && (!s || `${d.employees?.full_name} ${d.employees?.emp_code} ${d.title ?? ""}`.toLowerCase().includes(s)));
  const pending = (q.data ?? []).filter((d) => !d.verified).length;

  return (
    <div>
      <PageHeader title="Documents" subtitle="Employee documents: check, verify and upload" actions={<Button onClick={() => setUp(true)}><Upload className="h-4 w-4" /> Upload document</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "pending", label: `To verify (${pending})` }, { id: "all", label: "All documents" }]} />
      <div className="mb-3 grid gap-3 sm:grid-cols-[1fr_220px]">
        <Input label="Search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Employee name, code or title" />
        <Select label="Type" value={type} onChange={(e) => setType(e.target.value)} options={[{ value: "", label: "All types" }, ...DOC_TYPES.map((d) => ({ value: d, label: d.replace(/_/g, " ") }))]} />
      </div>
      <DataTable rows={rows} loading={q.isLoading} rowKey={(r) => r.id}
        empty={<p className="p-6 text-center text-subtle">{tab === "pending" ? "Every document is verified." : "No documents."}</p>} columns={[
          { key: "e", header: "Employee", cell: (r) => <Link to={`/employees/${r.employee_id}`} className="hover:underline"><b>{r.employees?.full_name}</b><div className="text-xs text-subtle">{r.employees?.emp_code}</div></Link> },
          { key: "t", header: "Document", cell: (r) => (
            <button className="inline-flex min-h-11 items-center gap-2 text-left text-primary hover:underline" onClick={() => openSignedFile("employee-documents", r.file_path)}>
              <Paperclip className="h-4 w-4" /><span><b className="capitalize">{r.doc_type.replace(/_/g, " ")}</b>{r.title && ` · ${r.title}`}</span>
            </button>
          ) },
          { key: "d", header: "Uploaded", cell: (r) => fmtDate(r.created_at) },
          { key: "s", header: "Status", cell: (r) => <Badge value={r.verified ? "approved" : "pending"} label={r.verified ? "Verified" : "To verify"} /> },
          { key: "a", header: "", cell: (r) => <Button variant={r.verified ? "ghost" : "secondary"} onClick={() => verify.mutate({ id: r.id, v: !r.verified })}>{r.verified ? "Unverify" : "Mark verified"}</Button> },
        ]} />
      {up && <UploadModal onClose={() => setUp(false)} />}
    </div>
  );
}
