import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Plus } from "lucide-react";
import { rpc, supabase, unwrap } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useAction, useTabParam } from "../lib/data";
import { markdownToHtml } from "../lib/markdown";
import { fmtDate } from "../lib/format";
import { Badge, Button, DataTable, Empty, Input, Modal, PageHeader, Panel, Spinner, Tabs, Textarea } from "../components/ui";
import { HolidayCalendar } from "../components/HolidayCalendar";

interface Policy { id: string; code: string; title: string; summary: string | null; version: string; status: string; effective_date: string | null; next_review_date: string | null; content: string; updated_at: string; approved_at: string | null }

export default function Policies() {
  const { me, isHr } = useAuth();
  const { is } = useAuth();
  const hrOnly = is("hr") && !is("super_admin");
  const [tab, setTab] = useTabParam<"policies" | "holidays">("policies");
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<Policy | null>(null);
  const [edit, setEdit] = useState<Policy | null>(null);
  const q = useQuery({ queryKey: ["policies"], queryFn: async () => unwrap(await supabase.from("policy_documents").select("*").order("sort_order")) as Policy[] });
  const acks = useQuery({
    queryKey: ["policy_acks", me?.id], enabled: !!me,
    queryFn: async () => unwrap(await supabase.from("policy_acknowledgements").select("policy_id, policy_version, acknowledged_at").eq("employee_id", me!.id)) as any[],
  });
  const ackFor = (p: Policy) => acks.data?.find((a) => a.policy_id === p.id && a.policy_version === p.version);

  const ack = useAction((id: string) => rpc("acknowledge_policy", { _policy_id: id }), { success: "Thanks, acknowledged", invalidate: [["policy_acks"], ["dashboard_summary"]], onDone: () => setOpen(null) });
  const approve = useAction((id: string) => rpc("approve_policy", { _policy_id: id }), { success: "Policy approved and published", invalidate: [["policies"]], onDone: () => setOpen(null) });
  const save = useAction(async (p: Policy) => unwrap(await supabase.from("policy_documents").update({ title: p.title, summary: p.summary, version: p.version, content: p.content, next_review_date: p.next_review_date || null, status: "draft" }).eq("id", p.id)),
    { success: "Saved as draft. Approve to publish.", invalidate: [["policies"]], onDone: () => setEdit(null) });

  const body = (
    <>
      {hrOnly ? (tab === "holidays" ? <HolidayCalendar /> : (
        <DataTable rows={q.data} loading={q.isLoading} rowKey={(p) => p.id} onRowClick={setOpen} empty={<Empty title="No policies yet" />} columns={[
          { key: "n", header: "Policy Name", cell: (p) => <div><b>{p.title}</b><div className="text-xs text-muted">{p.code} · v{p.version}</div></div> },
          { key: "u", header: "Last Updated", cell: (p) => fmtDate(p.updated_at) },
          { key: "s", header: "Status", cell: (p) => <Badge value={p.status} label={p.status === "approved" ? "Published" : p.status === "draft" ? "Awaiting Director" : undefined} /> },
        ]} />
      )) : tab === "holidays" ? <HolidayCalendar /> : q.isLoading ? <Spinner /> : !q.data?.length ? <Empty title="No policies published yet" /> : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {q.data.map((p) => {
            const a = ackFor(p);
            return (
              <button key={p.id} onClick={() => setOpen(p)} className="rounded-lg bg-white p-5 text-left shadow-card transition-all duration-200 ease-brand hover:shadow-elevated">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-subtle"><span>{p.code} · v{p.version}</span>{p.status !== "approved" ? <Badge value={p.status} /> : a ? <span className="flex items-center gap-1 text-green-700"><CheckCircle2 className="h-4 w-4" /> Acknowledged</span> : <Badge value="pending" label="To read" />}</div>
                <h3 className="mt-2 text-lg font-bold text-accent">{p.title}</h3>
                {p.summary && <p className="mt-1 line-clamp-3 text-sm text-muted">{p.summary}</p>}
                {p.effective_date && <p className="mt-2 text-xs text-subtle">Effective {fmtDate(p.effective_date)}</p>}
              </button>
            );
          })}
        </div>
      )}

    </>
  );

  return (
    <div>
      {hrOnly ? (
        <Panel title="Policies & Holiday" action={tab === "policies" && <Button onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add Policy</Button>}>
          <Tabs variant="underline" value={tab} onChange={setTab} tabs={[{ id: "policies", label: "Policies" }, { id: "holidays", label: "Holiday Calendar" }]} />
          {body}
        </Panel>
      ) : <>
        <PageHeader title="Policies" subtitle="Read every policy and acknowledge it. New versions need a fresh acknowledgement." />
        {body}
      </>}

      <Modal open={!!open} onClose={() => setOpen(null)} title={open ? `${open.code} · ${open.title}` : ""} wide>
        {open && (
          <>
            <article className="prose-policy max-h-[60vh] overflow-y-auto pr-2 text-sm" dangerouslySetInnerHTML={{ __html: markdownToHtml(open.content) }} />
            <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-line-strong pt-4">
              {isHr && <Button variant="ghost" onClick={() => { setEdit({ ...open }); setOpen(null); }}>Edit</Button>}
              {isHr && open.status === "draft" && <Button variant="secondary" loading={approve.isPending} onClick={() => approve.mutate(open.id)}>Approve & publish</Button>}
              {open.status === "approved" && me && (ackFor(open)
                ? <span className="text-sm text-green-700">You acknowledged v{open.version} on {fmtDate(ackFor(open).acknowledged_at)}</span>
                : <Button loading={ack.isPending} onClick={() => ack.mutate(open.id)}>I have read and agree</Button>)}
            </div>
          </>
        )}
      </Modal>

      {adding && <AddPolicyModal onClose={() => setAdding(false)} />}
      <Modal open={!!edit} onClose={() => setEdit(null)} title="Edit policy" wide>
        {edit && (
          <form className="grid gap-4 md:grid-cols-3" onSubmit={(e) => { e.preventDefault(); save.mutate(edit); }}>
            <Input className="md:col-span-2" label="Title" required value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
            <Input label="Version" required value={edit.version} onChange={(e) => setEdit({ ...edit, version: e.target.value })} hint="Bump it so everyone re-acknowledges" />
            <Textarea className="md:col-span-3" label="Summary" value={edit.summary ?? ""} onChange={(e) => setEdit({ ...edit, summary: e.target.value })} />
            <Input label="Next review" type="date" value={edit.next_review_date ?? ""} onChange={(e) => setEdit({ ...edit, next_review_date: e.target.value })} />
            <Textarea className="md:col-span-3 font-mono" label="Content (Markdown)" rows={16} value={edit.content} onChange={(e) => setEdit({ ...edit, content: e.target.value })} />
            <div className="flex justify-end gap-2 md:col-span-3"><Button type="button" variant="ghost" onClick={() => setEdit(null)}>Cancel</Button><Button type="submit" loading={save.isPending}>Save draft</Button></div>
          </form>
        )}
      </Modal>
    </div>
  );
}

function AddPolicyModal({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ code: "", title: "", version: "1.0", summary: "", content: "" });
  const save = useAction(async () => unwrap(await supabase.from("policy_documents").insert({ ...f, summary: f.summary || null, status: "draft", sort_order: 100 })),
    { success: "Policy saved as draft. The Director approves it to publish.", invalidate: [["policies"]], onDone: onClose });
  return (
    <Modal open title="Add policy" onClose={onClose} wide>
      <form className="grid gap-4 md:grid-cols-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <Input label="Code" required value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="HR-07" />
        <Input className="md:col-span-2" label="Policy name" required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Work From Home Policy" />
        <Textarea className="md:col-span-3" label="Summary" value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} />
        <Textarea className="md:col-span-3 font-mono" label="Content (Markdown)" required rows={14} value={f.content} onChange={(e) => setF({ ...f, content: e.target.value })} />
        <div className="flex justify-end gap-2 md:col-span-3"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending}>Save draft</Button></div>
      </form>
    </Modal>
  );
}
