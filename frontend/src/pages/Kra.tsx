import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { rpc, supabase, unwrap } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useAction, useDepartments, useEmployees, useTabParam } from "../lib/data";
import { fmtDate } from "../lib/format";
import { Badge, Button, Card, DataTable, Empty, Input, Modal, PageHeader, Panel, Select, Spinner, Tabs, Textarea, useToast } from "../components/ui";

interface ReviewRow { review_id: string; employee_id: string; year: number; quarter: number; status: string; full_name: string; emp_code: string; kra_count: number; total_weightage: number; score: number | null; rating: string | null }
interface Item { id?: string; title: string; kpi: string | null; weightage: number | string; target: number | string; actual: number | string | null; proof: string | null; manager_remarks: string | null }

const STEPS = ["draft", "active", "self_assessed", "manager_reviewed", "hr_reviewed", "approved", "closed"];
const STEP_LABEL: Record<string, string> = { draft: "Set KRAs", active: "Self review", self_assessed: "Manager review", manager_reviewed: "HR review", hr_reviewed: "Director approval", approved: "Feedback", closed: "Closed" };

function Stepper({ status }: { status: string }) {
  const idx = STEPS.indexOf(status);
  return (
    <ol className="mb-5 flex flex-wrap gap-1 text-xs">
      {STEPS.map((s, i) => (
        <li key={s} className={`rounded-full px-3 py-1 font-semibold ${i < idx ? "bg-surface text-primary" : i === idx ? "bg-primary text-white" : "bg-line text-subtle"}`}>{STEP_LABEL[s]}</li>
      ))}
    </ol>
  );
}

function ReviewModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { me, isHr, is } = useAuth();
  const emps = useEmployees(true);
  const q = useQuery({
    queryKey: ["kra", "review", id],
    queryFn: async () => {
      const [r, items] = await Promise.all([
        supabase.from("kra_reviews").select("*").eq("id", id).single(),
        supabase.from("kra_items").select("*").eq("review_id", id).order("sort_order"),
      ]);
      return { review: unwrap(r) as any, items: unwrap(items) as Item[] };
    },
  });
  const [items, setItems] = useState<Item[]>([]);
  const [text, setText] = useState("");
  useEffect(() => { if (q.data) setItems(q.data.items.map((i) => ({ ...i }))); }, [q.data]);

  const inv = [["kra"]];
  const act = (fn: string, args: Record<string, unknown>, msg: string, close = false) =>
    ({ fn, args, msg, close });
  const run = useAction(async (a: ReturnType<typeof act>) => rpc(a.fn, a.args), {
    invalidate: inv,
    onDone: () => setText(""),
  });
  const toast = useToast();
  const go = (a: ReturnType<typeof act>) => run.mutate(a, { onSuccess: () => { toast.ok(a.msg); if (a.close) onClose(); } });

  if (q.isLoading || !q.data) return <Modal open onClose={onClose} title="KRA review" wide><Spinner /></Modal>;
  const r = q.data.review;
  const emp = emps.data?.find((e) => e.id === r.employee_id);
  const isSelf = r.employee_id === me?.id;
  const canManage = isHr || (emp?.reporting_manager_id === me?.id);
  const total = items.reduce((s, i) => s + Number(i.weightage || 0), 0);
  const editDraft = r.status === "draft" && canManage;
  const selfEdit = r.status === "active" && isSelf;
  const mgrEdit = ["active", "self_assessed"].includes(r.status) && canManage && !isSelf;
  const set = (i: number, k: keyof Item, v: string) => setItems(items.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const achievement = (i: Item) => i.actual != null && i.actual !== "" && Number(i.target) > 0 ? Math.min(120, (Number(i.actual) / Number(i.target)) * 100) : null;

  return (
    <Modal open onClose={onClose} title={`${emp?.full_name ?? "KRA"} · Q${r.quarter} ${r.year}`} wide>
      <Stepper status={r.status} />
      {r.final_score != null && (
        <div className="mb-4 flex items-center gap-3 rounded-md bg-surface p-3"><span className="text-3xl font-bold text-primary">{Number(r.final_score)}</span><Badge value="approved" label={r.rating} /></div>
      )}

      <div className="table-wrap">
        <table className="tbl">
          <thead><tr><th>KRA</th><th>KPI</th><th className="w-24">Weight %</th><th className="w-28">Target</th><th className="w-28">Actual</th><th>Proof / remarks</th><th className="w-20">Score</th>{editDraft && <th />}</tr></thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={it.id ?? i}>
                <td>{editDraft ? <input aria-label="KRA" className="field" value={it.title} onChange={(e) => set(i, "title", e.target.value)} /> : <b>{it.title}</b>}</td>
                <td>{editDraft ? <input aria-label="KPI" className="field" value={it.kpi ?? ""} onChange={(e) => set(i, "kpi", e.target.value)} /> : it.kpi}</td>
                <td>{editDraft ? <input aria-label="Weight" type="number" className="field" value={it.weightage} onChange={(e) => set(i, "weightage", e.target.value)} /> : Number(it.weightage)}</td>
                <td>{editDraft ? <input aria-label="Target" type="number" step="any" className="field" value={it.target} onChange={(e) => set(i, "target", e.target.value)} /> : Number(it.target)}</td>
                <td>{selfEdit || mgrEdit ? <input aria-label="Actual" type="number" step="any" className="field" value={it.actual ?? ""} onChange={(e) => set(i, "actual", e.target.value)} /> : it.actual ?? "—"}</td>
                <td>
                  {selfEdit ? <input aria-label="Proof" className="field" placeholder="Link / evidence" value={it.proof ?? ""} onChange={(e) => set(i, "proof", e.target.value)} />
                    : mgrEdit ? <><div className="mb-1 text-xs text-subtle">{it.proof}</div><input aria-label="Manager remark" className="field" placeholder="Manager remark" value={it.manager_remarks ?? ""} onChange={(e) => set(i, "manager_remarks", e.target.value)} /></>
                    : <div className="text-xs">{it.proof}{it.manager_remarks && <div className="text-subtle">Mgr: {it.manager_remarks}</div>}</div>}
                </td>
                <td>{achievement(it) != null ? `${achievement(it)!.toFixed(0)}%` : "—"}</td>
                {editDraft && <td><button aria-label="Remove" className="flex h-11 w-11 items-center justify-center text-red-600" onClick={() => setItems(items.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editDraft && (
        <div className="mt-2 flex items-center justify-between text-sm">
          <Button variant="ghost" disabled={items.length >= 6} onClick={() => setItems([...items, { title: "", kpi: "", weightage: 20, target: 100, actual: null, proof: null, manager_remarks: null }])}><Plus className="h-4 w-4" /> Add KRA</Button>
          <span className={total === 100 ? "text-green-700" : "text-red-600"}>Total weight {total}% (must be 100, 4–6 KRAs, 10–40% each)</span>
        </div>
      )}

      {[["Employee comment", r.employee_comment], ["Manager remarks", r.manager_remarks], ["HR remarks", r.hr_remarks], ["Director remarks", r.director_remarks], ["Improvement points", r.improvement_points]]
        .filter(([, v]) => v).map(([k, v]) => <p key={k} className="mt-3 text-sm"><b>{k}:</b> {v}</p>)}

      <div className="mt-5 space-y-3 border-t border-line-strong pt-4">
        {(selfEdit || mgrEdit || ["manager_reviewed", "hr_reviewed", "approved"].includes(r.status)) && (
          <Textarea label={selfEdit ? "Your comment" : r.status === "approved" ? "Improvement points" : "Remarks"} value={text} onChange={(e) => setText(e.target.value)} />
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {editDraft && <Button variant="secondary" loading={run.isPending} onClick={() => go(act("kra_save_items", { _review_id: id, _items: items.map((i) => ({ title: i.title, kpi: i.kpi, weightage: Number(i.weightage), target: Number(i.target) })) }, "Saved"))}>Save KRAs</Button>}
          {r.status === "draft" && (canManage || isSelf) && <Button loading={run.isPending} onClick={() => go(act("kra_agree", { _review_id: id }, "Agreed"))}>Agree & activate</Button>}
          {selfEdit && <>
            <Button variant="secondary" loading={run.isPending} onClick={() => go(act("kra_self_assess", { _review_id: id, _actuals: items.map((i) => ({ id: i.id, actual: i.actual === "" ? null : i.actual, proof: i.proof })), _comment: text || null, _submit: false }, "Saved"))}>Save draft</Button>
            <Button loading={run.isPending} onClick={() => go(act("kra_self_assess", { _review_id: id, _actuals: items.map((i) => ({ id: i.id, actual: i.actual === "" ? null : i.actual, proof: i.proof })), _comment: text || null, _submit: true }, "Submitted", true))}>Submit self review</Button>
          </>}
          {mgrEdit && <Button loading={run.isPending} onClick={() => go(act("kra_manager_review", { _review_id: id, _items: items.map((i) => ({ id: i.id, actual: i.actual === "" ? null : i.actual, manager_remarks: i.manager_remarks })), _remarks: text || null }, "Reviewed", true))}>Submit manager review</Button>}
          {r.status === "manager_reviewed" && isHr && <Button loading={run.isPending} onClick={() => go(act("kra_hr_review", { _review_id: id, _remarks: text || null }, "Reviewed", true))}>Complete HR review</Button>}
          {r.status === "hr_reviewed" && is("super_admin") && <Button loading={run.isPending} onClick={() => go(act("kra_approve", { _review_id: id, _remarks: text || null }, "Approved", true))}>Approve (Director)</Button>}
          {r.status === "approved" && isHr && <Button loading={run.isPending} onClick={() => go(act("kra_close", { _review_id: id, _improvement_points: text || null }, "Closed", true))}>Close with feedback</Button>}
          {isHr && !["draft", "closed"].includes(r.status) && (
            <Button variant="ghost" onClick={() => { const to = prompt("Send back to which stage? (draft, active, self_assessed, manager_reviewed)", "active"); if (to) go(act("kra_send_back", { _review_id: id, _to: to, _note: text || null }, "Sent back", true)); }}>Send back</Button>
          )}
        </div>
        {r.approved_at && <p className="text-right text-xs text-subtle">Approved {fmtDate(r.approved_at)}</p>}
      </div>
    </Modal>
  );
}

function CreateModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const emps = useEmployees();
  const now = new Date();
  const [f, setF] = useState({ emp: "", year: now.getFullYear(), quarter: Math.floor(now.getMonth() / 3) + 1 });
  const save = useAction(() => rpc<{ id: string }>("kra_create_review", { _employee_id: f.emp, _year: f.year, _quarter: f.quarter }),
    { success: "Review created", invalidate: [["kra"]], onDone: (r) => onCreated(r.id) });
  return (
    <Modal open onClose={onClose} title="New quarterly KRA review">
      <form className="grid gap-4 md:grid-cols-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <Select className="md:col-span-3" label="Employee" required placeholder="Choose…" value={f.emp} onChange={(e) => setF({ ...f, emp: e.target.value })} options={(emps.data ?? []).map((e) => ({ value: e.id, label: `${e.full_name} (${e.emp_code})` }))} />
        <Input label="Year" type="number" value={f.year} onChange={(e) => setF({ ...f, year: Number(e.target.value) })} />
        <Select label="Quarter" value={String(f.quarter)} onChange={(e) => setF({ ...f, quarter: Number(e.target.value) })} options={[1, 2, 3, 4].map((x) => ({ value: String(x), label: `Q${x}` }))} />
        <div className="flex items-end justify-end"><Button type="submit" loading={save.isPending}>Create</Button></div>
      </form>
    </Modal>
  );
}

function StartCycleModal({ onClose }: { onClose: () => void }) {
  const depts = useDepartments();
  const now = new Date();
  const [f, setF] = useState({ year: now.getFullYear(), quarter: Math.floor(now.getMonth() / 3) + 1, dept: "" });
  const save = useAction(() => rpc<number>("kra_start_cycle", { _year: f.year, _quarter: f.quarter, _department_id: f.dept || null }),
    { success: (n) => (n ? `Appraisal cycle started: ${n} review(s) created` : "Everyone already has a review for this quarter"), invalidate: [["kra"], ["hr_actions"]], onDone: onClose });
  return (
    <Modal open onClose={onClose} title="Start appraisal cycle">
      <form className="grid gap-4 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <Input label="Year" type="number" value={f.year} onChange={(e) => setF({ ...f, year: Number(e.target.value) })} />
        <Select label="Quarter" value={String(f.quarter)} onChange={(e) => setF({ ...f, quarter: Number(e.target.value) })} options={[1, 2, 3, 4].map((x) => ({ value: String(x), label: `Q${x}` }))} />
        <Select className="md:col-span-2" label="Department" value={f.dept} onChange={(e) => setF({ ...f, dept: e.target.value })} options={[{ value: "", label: "Whole company" }, ...(depts.data ?? []).map((d) => ({ value: d.id, label: d.name }))]} />
        <p className="text-sm text-subtle md:col-span-2">Creates a draft review for every active employee who doesn't have one for this quarter. Managers then set 4–6 KRAs for their team.</p>
        <div className="flex justify-end gap-2 md:col-span-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending}>Start cycle</Button></div>
      </form>
    </Modal>
  );
}

function KraStandard() {
  const { me, isManager, isHr } = useAuth();
  const [tab, setTab] = useState<"mine" | "team">(isHr ? "team" : "mine");
  const [cycle, setCycle] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [create, setCreate] = useState(false);
  const q = useQuery({
    queryKey: ["kra", "list"],
    queryFn: async () => unwrap(await supabase.from("kra_review_scores").select("*").order("year", { ascending: false }).order("quarter", { ascending: false })) as ReviewRow[],
  });
  const annual = useQuery({
    queryKey: ["kra", "annual", me?.id], enabled: !!me,
    queryFn: async () => unwrap(await supabase.from("kra_annual_scores").select("*").eq("employee_id", me!.id).order("year", { ascending: false })) as any[],
  });
  const rows = (q.data ?? []).filter((r) => (tab === "mine" ? r.employee_id === me?.id : r.employee_id !== me?.id));

  return (
    <div>
      <PageHeader title="KRA & Appraisal" subtitle="Quarterly reviews · 4–6 KRAs · weights total 100% · achievement capped at 120%"
        actions={<>{isHr && <Button onClick={() => setCycle(true)}><Plus className="h-4 w-4" /> Start appraisal cycle</Button>}{isManager && <Button variant={isHr ? "secondary" : "primary"} onClick={() => setCreate(true)}><Plus className="h-4 w-4" /> New review</Button>}</>} />
      {tab === "mine" && !!annual.data?.length && (
        <div className="mb-5 grid gap-3 md:grid-cols-4">
          {annual.data.map((a) => <Card key={a.year} title={`${a.year} annual`}><div className="text-3xl font-bold text-primary">{Number(a.annual_score)}</div><div className="text-sm">{a.annual_rating} · {a.quarters} quarter(s)</div></Card>)}
        </div>
      )}
      {isManager && <Tabs value={tab} onChange={setTab} tabs={[{ id: "mine", label: "My reviews" }, { id: "team", label: isHr ? "All employees" : "Team reviews" }]} />}
      {cycle && <StartCycleModal onClose={() => setCycle(false)} />}
      <DataTable rows={rows} loading={q.isLoading} rowKey={(r) => r.review_id} onRowClick={(r) => setOpen(r.review_id)}
        empty={<Empty title="No reviews" hint={tab === "mine" ? "Your manager or HR sets your KRAs each quarter." : undefined} />} columns={[
          ...(tab === "team" ? [{ key: "e", header: "Employee", cell: (r: ReviewRow) => <div><b>{r.full_name}</b><div className="text-xs text-subtle">{r.emp_code}</div></div> }] : []),
          { key: "p", header: "Period", cell: (r) => `Q${r.quarter} ${r.year}` },
          { key: "k", header: "KRAs", cell: (r) => `${r.kra_count} · ${Number(r.total_weightage)}%` },
          { key: "s", header: "Stage", cell: (r) => <Badge value={r.status} label={STEP_LABEL[r.status]} /> },
          { key: "sc", header: "Score", cell: (r) => r.score != null ? <b>{Number(r.score)}</b> : "—" },
          { key: "r", header: "Rating", cell: (r) => r.rating ?? "—" },
        ]} />
      {open && <ReviewModal id={open} onClose={() => setOpen(null)} />}
      {create && <CreateModal onClose={() => setCreate(false)} onCreated={(id) => { setCreate(false); setOpen(id); }} />}
    </div>
  );
}

const QMONTHS = ["Jan – Mar", "Apr – Jun", "Jul – Sep", "Oct – Dec"];

/** HR: appraisal cycles by quarter (master UI screen 8), plus HR's own reviews. */
function HrAppraisal() {
  const { me } = useAuth();
  const [tab, setTab] = useTabParam<"cycle" | "mine">("cycle");
  const [start, setStart] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["kra", "list"],
    queryFn: async () => unwrap(await supabase.from("kra_review_scores").select("*").order("year", { ascending: false }).order("quarter", { ascending: false })) as ReviewRow[],
  });
  const now = new Date();
  const curY = now.getFullYear(), curQ = Math.floor(now.getMonth() / 3) + 1;
  const all = q.data ?? [];
  const keys = new Set(all.map((r) => `${r.year}-${r.quarter}`));
  for (let qq = 1; qq <= 4; qq++) keys.add(`${curY}-${qq}`);
  const cycles = [...keys].map((k) => { const [y, qq] = k.split("-").map(Number); return { y, q: qq, key: k, reviews: all.filter((r) => r.year === y && r.quarter === qq) }; })
    .sort((a, b) => b.y - a.y || b.q - a.q);
  const status = (c: (typeof cycles)[number]) => {
    if (c.reviews.length) return c.reviews.every((r) => r.status === "closed") ? "Completed" : "In Progress";
    const idx = c.y * 4 + c.q, cur = curY * 4 + curQ;
    return idx < cur ? "Not started" : idx <= cur + 1 ? "Upcoming" : "Planned";
  };
  const tone: Record<string, string> = { "In Progress": "bg-amber-50 text-amber-700", Completed: "bg-green-50 text-green-700", Upcoming: "bg-blue-50 text-blue-700", Planned: "bg-surface text-muted", "Not started": "bg-surface text-muted" };
  const picked = cycles.find((c) => c.key === sel);
  const mine = all.filter((r) => r.employee_id === me?.id);
  const reviewCols = (withEmp: boolean) => [
    ...(withEmp ? [{ key: "e", header: "Employee", cell: (r: ReviewRow) => <div><b>{r.full_name}</b><div className="text-xs text-muted">{r.emp_code}</div></div> }] : [{ key: "p", header: "Period", cell: (r: ReviewRow) => `Q${r.quarter} ${r.year}` }]),
    { key: "k", header: "KRAs", cell: (r: ReviewRow) => `${r.kra_count} · ${Number(r.total_weightage)}%` },
    { key: "s", header: "Stage", cell: (r: ReviewRow) => <Badge value={r.status} label={STEP_LABEL[r.status]} /> },
    { key: "sc", header: "Score", cell: (r: ReviewRow) => (r.score != null ? <b>{Number(r.score)}</b> : "—") },
    { key: "r", header: "Rating", cell: (r: ReviewRow) => r.rating ?? "—" },
  ];
  return (
    <div className="space-y-5">
      <Panel title="Performance & Appraisal" action={<Button onClick={() => setStart(true)}><Plus className="h-4 w-4" /> Start New Cycle</Button>}>
        <Tabs variant="underline" value={tab} onChange={setTab} tabs={[{ id: "cycle", label: "Appraisal Cycle" }, { id: "mine", label: "My Reviews" }]} />
        {tab === "cycle" ? (
          <DataTable rows={cycles} loading={q.isLoading} rowKey={(c) => c.key} onRowClick={(c) => setSel(c.reviews.length ? (sel === c.key ? null : c.key) : null)} columns={[
            { key: "c", header: "Cycle", cell: (c) => <b className={sel === c.key ? "text-primary" : ""}>Q{c.q} {c.y}</b> },
            { key: "p", header: "Period", cell: (c) => `${QMONTHS[c.q - 1]} ${c.y}` },
            { key: "n", header: "Reviews", cell: (c) => c.reviews.length ? `${c.reviews.filter((r) => r.status === "closed").length}/${c.reviews.length} closed` : "—" },
            { key: "s", header: "Status", cell: (c) => <span className={`inline-flex rounded-md px-2 py-0.5 text-xs font-semibold ${tone[status(c)]}`}>{status(c)}</span> },
          ]} />
        ) : (
          <DataTable rows={mine} loading={q.isLoading} rowKey={(r) => r.review_id} onRowClick={(r) => setOpen(r.review_id)} empty={<Empty title="No reviews yet" />} columns={reviewCols(false)} />
        )}
      </Panel>
      {tab === "cycle" && picked && (
        <Panel title={`Q${picked.q} ${picked.y} reviews`} action={<button className="text-sm font-semibold text-primary hover:underline" onClick={() => setSel(null)}>Close</button>}>
          <DataTable rows={picked.reviews} rowKey={(r) => r.review_id} onRowClick={(r) => setOpen(r.review_id)} columns={reviewCols(true)} />
        </Panel>
      )}
      {start && <StartCycleModal onClose={() => setStart(false)} />}
      {open && <ReviewModal id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

export default function Kra() {
  const { is } = useAuth();
  return is("hr") && !is("super_admin") ? <HrAppraisal /> : <KraStandard />;
}
