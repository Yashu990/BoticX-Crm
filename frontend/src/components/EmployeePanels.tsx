import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Circle, MinusCircle, Paperclip, Upload } from "lucide-react";
import { openSignedFile, rpc, supabase, unwrap, uploadFile } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useAction } from "../lib/data";
import { fmtDate } from "../lib/format";
import { Badge, Button, Card, Empty, Input, Select, Spinner } from "./ui";

export const DOC_TYPES = ["pan", "aadhaar_masked", "address_proof", "photo", "education", "experience", "relieving", "payslips_previous", "cheque", "offer_signed", "nda_signed", "medical", "other"];

export function DocumentsPanel({ employeeId }: { employeeId: string }) {
  const { isHr } = useAuth();
  const key = ["documents", employeeId];
  const q = useQuery({ queryKey: key, queryFn: async () => unwrap(await supabase.from("employee_documents").select("*").eq("employee_id", employeeId).order("created_at", { ascending: false })) as any[] });
  const [docType, setDocType] = useState("pan");
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);

  const upload = useAction(async () => {
    const path = await uploadFile("employee-documents", employeeId, file!);
    unwrap(await supabase.from("employee_documents").insert({ employee_id: employeeId, doc_type: docType, title: title || null, file_path: path }));
  }, { success: "Document uploaded", invalidate: [key], onDone: () => { setFile(null); setTitle(""); } });
  const verify = useAction(async ({ id, v }: { id: string; v: boolean }) => unwrap(await supabase.from("employee_documents").update({ verified: v }).eq("id", id)), { invalidate: [key] });

  return (
    <Card title="Documents">
      <form className="mb-4 grid gap-3 md:grid-cols-4" onSubmit={(e) => { e.preventDefault(); if (file) upload.mutate(undefined); }}>
        <Select label="Type" value={docType} onChange={(e) => setDocType(e.target.value)} options={DOC_TYPES.map((d) => ({ value: d, label: d.replace(/_/g, " ") }))} />
        <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Optional" />
        <div><label className="label" htmlFor={`doc-${employeeId}`}>File (PDF / image, 10 MB)</label><input id={`doc-${employeeId}`} type="file" accept=".pdf,image/*" className="field" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
        <div className="flex items-end"><Button type="submit" disabled={!file} loading={upload.isPending} className="w-full"><Upload className="h-4 w-4" /> Upload</Button></div>
      </form>
      <p className="mb-3 text-xs text-subtle">For Aadhaar upload a masked copy only (last 4 digits visible).</p>
      {q.isLoading ? <Spinner /> : !q.data?.length ? <Empty title="No documents uploaded" /> : (
        <ul className="divide-y divide-line">
          {q.data.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <button className="inline-flex min-h-11 items-center gap-2 text-left text-primary hover:underline" onClick={() => openSignedFile("employee-documents", d.file_path)}>
                <Paperclip className="h-4 w-4" /> <span><b className="capitalize">{d.doc_type.replace(/_/g, " ")}</b>{d.title && ` · ${d.title}`}</span>
              </button>
              <span className="flex items-center gap-2 text-xs text-subtle">
                {fmtDate(d.created_at)}
                {d.verified ? <Badge value="approved" label="Verified" /> : <Badge value="pending" label="Unverified" />}
                {isHr && <Button variant="ghost" onClick={() => verify.mutate({ id: d.id, v: !d.verified })}>{d.verified ? "Unverify" : "Verify"}</Button>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function ChecklistPanel({ employeeId, kind }: { employeeId: string; kind: "joining" | "exit" }) {
  const key = ["checklist", employeeId, kind];
  const q = useQuery({ queryKey: key, queryFn: async () => unwrap(await supabase.from("employee_checklist_items").select("*").eq("employee_id", employeeId).eq("kind", kind).order("sort_order")) as any[] });
  const upd = useAction(({ id, status }: { id: string; status: string }) => rpc("update_checklist_item", { _item_id: id, _status: status }), { invalidate: [key, ["checklist_progress"]] });
  const items = q.data ?? [];
  const done = items.filter((i) => i.status !== "pending").length;

  return (
    <Card title={`${kind === "joining" ? "Joining" : "Exit"} checklist`} action={items.length > 0 && <span className="text-sm font-semibold text-primary">{done}/{items.length}</span>}>
      {q.isLoading ? <Spinner /> : !items.length ? <Empty title="No checklist" /> : (
        <>
          <div className="mb-3 h-2 overflow-hidden rounded-full bg-line"><div className="h-full bg-primary transition-all duration-500 ease-brand" style={{ width: `${(done / items.length) * 100}%` }} /></div>
          <ul className="divide-y divide-line">
            {items.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-2 py-1.5">
                <span className="flex items-center gap-2">
                  {i.status === "done" ? <CheckCircle2 className="h-5 w-5 text-green-600" /> : i.status === "na" ? <MinusCircle className="h-5 w-5 text-subtle" /> : <Circle className="h-5 w-5 text-line-strong" />}
                  <span className={i.status !== "pending" ? "text-subtle" : ""}>{i.label}</span>
                  <span className="text-xs text-subtle">· {i.responsible}</span>
                </span>
                <select aria-label={`Status of ${i.label}`} className="min-h-11 rounded-md border border-line-strong bg-white px-2 text-sm" value={i.status} onChange={(e) => upd.mutate({ id: i.id, status: e.target.value })}>
                  <option value="pending">Pending</option><option value="done">Done</option><option value="na">N/A</option>
                </select>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
