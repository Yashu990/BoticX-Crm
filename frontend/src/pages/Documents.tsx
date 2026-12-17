import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, Folder, Paperclip, Trash2, Upload } from "lucide-react";
import { openSignedFile, supabase, unwrap, uploadFile } from "../lib/supabase";
import { useAction, useEmployees, useTabParam } from "../lib/data";
import { fmtDate, titleCase } from "../lib/format";
import { Badge, Button, DataTable, Empty, Input, Modal, Panel, Select, Tabs } from "../components/ui";
import { DOC_TYPES } from "../components/EmployeePanels";
import Letters from "./Letters";

interface Doc { id: string; employee_id: string; doc_type: string; title: string | null; file_path: string; verified: boolean; created_at: string; employees: { full_name: string; emp_code: string } | null }
interface CDoc { id: string; title: string; category: string; file_path: string; created_at: string }

const EMP_FOLDERS: { name: string; types: string[] }[] = [
  { name: "ID Proofs", types: ["pan", "aadhaar_masked", "photo"] },
  { name: "Address Proof", types: ["address_proof"] },
  { name: "Offer & Appointment", types: ["offer_signed", "nda_signed"] },
  { name: "Compensation & HR Letters", types: ["payslips_previous", "relieving", "experience", "cheque"] },
  { name: "Other Documents", types: [] }, // everything else
];
const folderOf = (t: string) => EMP_FOLDERS.find((f) => f.types.includes(t))?.name ?? "Other Documents";
const COMPANY_CATS = ["Policies", "Forms & Templates", "Compliance & Legal", "Registrations & Certificates", "Other"];
const INV = [["all-documents"], ["documents"], ["hr_actions"]];

function UploadModal({ onClose }: { onClose: () => void }) {
  const emps = useEmployees();
  const [emp, setEmp] = useState("");
  const [docType, setDocType] = useState("offer_signed");
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const save = useAction(async () => {
    const path = await uploadFile("employee-documents", emp, file!);
    unwrap(await supabase.from("employee_documents").insert({ employee_id: emp, doc_type: docType, title: title || null, file_path: path, verified: true }));
  }, { success: "Document uploaded", invalidate: INV, onDone: onClose });
  return (
    <Modal open title="Upload employee document" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <Select label="Employee" required value={emp} onChange={(e) => setEmp(e.target.value)} placeholder="Choose…" options={(emps.data ?? []).map((x) => ({ value: x.id, label: `${x.full_name} (${x.emp_code})` }))} />
        <Select label="Type" value={docType} onChange={(e) => setDocType(e.target.value)} options={DOC_TYPES.map((d) => ({ value: d, label: `${titleCase(d)} · ${folderOf(d)}` }))} />
        <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Signed offer letter" />
        <div><label className="label" htmlFor="doc-file">File (PDF / image, 10 MB)</label><input id="doc-file" type="file" required accept=".pdf,image/*" className="field" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!emp || !file} loading={save.isPending}><Upload className="h-4 w-4" /> Upload</Button></div>
      </form>
    </Modal>
  );
}

function CompanyUploadModal({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ title: "", category: COMPANY_CATS[0] });
  const [file, setFile] = useState<File | null>(null);
  const save = useAction(async () => {
    const path = await uploadFile("employee-documents", "company", file!);
    unwrap(await supabase.from("company_documents").insert({ ...f, file_path: path }));
  }, { success: "Company document uploaded", invalidate: [["company-documents"]], onDone: onClose });
  return (
    <Modal open title="Upload company document" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <Input label="Title *" required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. GST registration certificate" />
        <Select label="Folder" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} options={COMPANY_CATS.map((c) => ({ value: c, label: c }))} />
        <div><label className="label" htmlFor="cdoc-file">File (PDF / image, 10 MB)</label><input id="cdoc-file" type="file" required accept=".pdf,image/*" className="field" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!file} loading={save.isPending}><Upload className="h-4 w-4" /> Upload</Button></div>
      </form>
    </Modal>
  );
}

function FolderList({ folders, onOpen }: { folders: { name: string; count: number; extra?: React.ReactNode }[]; onOpen: (name: string) => void }) {
  return (
    <ul className="divide-y divide-line">
      {folders.map((f) => (
        <li key={f.name}>
          <button onClick={() => onOpen(f.name)} className="flex min-h-14 w-full items-center gap-3 px-1 text-left hover:bg-surface/50">
            <Folder className="h-6 w-6 fill-amber-300 text-amber-400" aria-hidden />
            <span className="flex-1 font-semibold text-ink">{f.name}</span>
            {f.extra}
            <span className="text-sm text-muted">{f.count} Files</span>
            <ChevronRight className="h-4 w-4 text-muted" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

function EmployeeDocs() {
  const [folder, setFolder] = useState<string | null>(null);
  const [pendingOnly, setPendingOnly] = useState(false);
  const [search, setSearch] = useState("");
  const q = useQuery({
    queryKey: ["all-documents"],
    queryFn: async () => unwrap(await supabase.from("employee_documents").select("*, employees(full_name, emp_code)").order("created_at", { ascending: false })) as unknown as Doc[],
  });
  const verify = useAction(async ({ id, v }: { id: string; v: boolean }) => unwrap(await supabase.from("employee_documents").update({ verified: v }).eq("id", id)), { invalidate: INV });
  const all = q.data ?? [];
  const toVerify = all.filter((d) => !d.verified).length;
  if (!folder && !pendingOnly) return (
    <>
      {toVerify > 0 && <button onClick={() => setPendingOnly(true)} className="mb-3 inline-flex min-h-11 items-center gap-2 rounded-md bg-amber-50 px-3 text-sm font-semibold text-amber-800">{toVerify} document(s) to verify <ChevronRight className="h-4 w-4" /></button>}
      <FolderList onOpen={setFolder} folders={EMP_FOLDERS.map((f) => {
        const docs = all.filter((d) => folderOf(d.doc_type) === f.name);
        const pend = docs.filter((d) => !d.verified).length;
        return { name: f.name, count: docs.length, extra: pend ? <Badge value="pending" label={`${pend} to verify`} /> : undefined };
      })} />
    </>
  );
  const t = search.trim().toLowerCase();
  const rows = all.filter((d) => (pendingOnly ? !d.verified : folderOf(d.doc_type) === folder) && (!t || `${d.employees?.full_name} ${d.employees?.emp_code} ${d.title ?? ""}`.toLowerCase().includes(t)));
  return (
    <>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <button onClick={() => { setFolder(null); setPendingOnly(false); }} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary hover:underline"><ArrowLeft className="h-4 w-4" /> All folders · <span className="text-ink">{pendingOnly ? "To verify" : folder}</span></button>
        <div className="w-full max-w-xs"><Input label="Search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Employee name or code" /></div>
      </div>
      <DataTable rows={rows} loading={q.isLoading} rowKey={(r) => r.id} empty={<Empty title="No documents here" />} columns={[
        { key: "e", header: "Employee", cell: (r) => <Link to={`/employees/${r.employee_id}`} className="hover:underline"><b>{r.employees?.full_name}</b><div className="text-xs text-muted">{r.employees?.emp_code}</div></Link> },
        { key: "t", header: "Document", cell: (r) => <button className="inline-flex min-h-11 items-center gap-2 text-left text-primary hover:underline" onClick={() => openSignedFile("employee-documents", r.file_path)}><Paperclip className="h-4 w-4" /><span>{titleCase(r.doc_type)}{r.title && ` · ${r.title}`}</span></button> },
        { key: "d", header: "Uploaded", cell: (r) => fmtDate(r.created_at) },
        { key: "s", header: "Status", cell: (r) => <Badge value={r.verified ? "approved" : "pending"} label={r.verified ? "Verified" : "To verify"} /> },
        { key: "a", header: "", className: "text-right", cell: (r) => <Button variant={r.verified ? "ghost" : "secondary"} onClick={() => verify.mutate({ id: r.id, v: !r.verified })}>{r.verified ? "Unverify" : "Mark verified"}</Button> },
      ]} />
    </>
  );
}

function CompanyDocs() {
  const [folder, setFolder] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["company-documents"], queryFn: async () => unwrap(await supabase.from("company_documents").select("*").order("created_at", { ascending: false })) as CDoc[] });
  const del = useAction(async (id: string) => unwrap(await supabase.from("company_documents").delete().eq("id", id)), { success: "Removed", invalidate: [["company-documents"]] });
  const all = q.data ?? [];
  if (!folder) return <FolderList onOpen={setFolder} folders={COMPANY_CATS.map((c) => ({ name: c, count: all.filter((d) => d.category === c).length }))} />;
  return (
    <>
      <button onClick={() => setFolder(null)} className="mb-3 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary hover:underline"><ArrowLeft className="h-4 w-4" /> All folders · <span className="text-ink">{folder}</span></button>
      <DataTable rows={all.filter((d) => d.category === folder)} loading={q.isLoading} rowKey={(r) => r.id} empty={<Empty title="No files in this folder" />} columns={[
        { key: "t", header: "Document", cell: (r) => <button className="inline-flex min-h-11 items-center gap-2 text-left text-primary hover:underline" onClick={() => openSignedFile("employee-documents", r.file_path)}><Paperclip className="h-4 w-4" />{r.title}</button> },
        { key: "d", header: "Uploaded", cell: (r) => fmtDate(r.created_at) },
        { key: "x", header: "", className: "text-right", cell: (r) => <button aria-label="Delete" className="inline-flex h-11 w-11 items-center justify-center text-red-600" onClick={() => confirm(`Delete ${r.title}?`) && del.mutate(r.id)}><Trash2 className="h-4 w-4" /></button> },
      ]} />
    </>
  );
}

export default function Documents() {
  const [tab, setTab] = useTabParam<"employee" | "company" | "templates">("employee");
  const [up, setUp] = useState(false);
  return (
    <Panel title="Documents" action={tab !== "templates" && <Button onClick={() => setUp(true)}><Upload className="h-4 w-4" /> Upload</Button>}>
      <Tabs variant="underline" value={tab} onChange={setTab} tabs={[{ id: "employee", label: "Employee Docs" }, { id: "company", label: "Company Docs" }, { id: "templates", label: "Templates" }]} />
      {tab === "employee" && <EmployeeDocs />}
      {tab === "company" && <CompanyDocs />}
      {tab === "templates" && <Letters embedded />}
      {up && (tab === "company" ? <CompanyUploadModal onClose={() => setUp(false)} /> : <UploadModal onClose={() => setUp(false)} />)}
    </Panel>
  );
}
