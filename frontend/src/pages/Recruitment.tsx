import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Paperclip, Plus, UserPlus } from "lucide-react";
import { openSignedFile, supabase, unwrap, uploadFile } from "../lib/supabase";
import { useAction, useDepartments, useRegions, useTabParam } from "../lib/data";
import { fmtDate, fmtDateTime, titleCase } from "../lib/format";
import { Avatar, Badge, Button, DataTable, Empty, Input, Modal, Panel, Select, Tabs, Textarea } from "../components/ui";
import { EMPLOYMENT_TYPES } from "./Employees";

interface Job { id: string; title: string; department_id: string | null; region_id: string | null; employment_type: string; positions: number; description: string | null; status: string; created_at: string }
interface Cand { id: string; job_id: string; full_name: string; email: string | null; phone: string | null; source: string | null; resume_path: string | null; stage: string; interview_at: string | null; notes: string | null; created_at: string }

export const STAGES = ["applied", "shortlisted", "interview", "offer", "hired", "rejected"];
const STAGE_TONE: Record<string, string> = { applied: "draft", shortlisted: "issued", interview: "pending", offer: "on_leave", hired: "approved", rejected: "rejected" };
const JOB_STATUS: Record<string, { label: string; tone: string }> = { open: { label: "Active", tone: "approved" }, on_hold: { label: "On hold", tone: "pending" }, closed: { label: "Closed", tone: "closed" } };
const INV = [["recruitment"], ["hr_actions"]];

function JobModal({ job, onClose }: { job?: Job; onClose: () => void }) {
  const depts = useDepartments();
  const regions = useRegions();
  const [f, setF] = useState({ title: job?.title ?? "", department_id: job?.department_id ?? "", region_id: job?.region_id ?? "", employment_type: job?.employment_type ?? "full_time", positions: String(job?.positions ?? 1), description: job?.description ?? "", status: job?.status ?? "open" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = useAction(async () => {
    const row = { ...f, department_id: f.department_id || null, region_id: f.region_id || null, positions: Number(f.positions) || 1, description: f.description || null };
    unwrap(job ? await supabase.from("job_openings").update(row).eq("id", job.id) : await supabase.from("job_openings").insert(row));
  }, { success: job ? "Position updated" : "Position created", invalidate: INV, onDone: onClose });
  return (
    <Modal open title={job ? "Edit position" : "Create position"} onClose={onClose}>
      <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <Input className="md:col-span-2" label="Position *" required value={f.title} onChange={set("title")} placeholder="e.g. Frontend Developer" />
        <Select label="Department" placeholder="Select" value={f.department_id} onChange={set("department_id")} options={(depts.data ?? []).map((d) => ({ value: d.id, label: d.name }))} />
        <Select label="Region" placeholder="Any" value={f.region_id} onChange={set("region_id")} options={(regions.data ?? []).map((r) => ({ value: r.id, label: r.name }))} />
        <Select label="Employment type" value={f.employment_type} onChange={set("employment_type")} options={EMPLOYMENT_TYPES.map((t) => ({ value: t, label: titleCase(t) }))} />
        <Input label="Openings" type="number" min="1" value={f.positions} onChange={set("positions")} />
        <Textarea className="md:col-span-2" label="Job description" rows={4} value={f.description} onChange={set("description")} />
        {job && <Select label="Status" value={f.status} onChange={set("status")} options={Object.entries(JOB_STATUS).map(([v, x]) => ({ value: v, label: x.label }))} />}
        <div className="flex justify-end gap-2 md:col-span-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending}>Save</Button></div>
      </form>
    </Modal>
  );
}

function CandidateModal({ cand, jobs, defaultJob, onClose }: { cand?: Cand; jobs: Job[]; defaultJob?: string; onClose: () => void }) {
  const [f, setF] = useState({
    job_id: cand?.job_id ?? defaultJob ?? jobs.find((j) => j.status === "open")?.id ?? "", full_name: cand?.full_name ?? "", email: cand?.email ?? "", phone: cand?.phone ?? "",
    source: cand?.source ?? "", stage: cand?.stage ?? "applied", interview_at: cand?.interview_at ? cand.interview_at.slice(0, 16) : "", notes: cand?.notes ?? "",
  });
  const [file, setFile] = useState<File | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = useAction(async () => {
    const resume_path = file ? await uploadFile("employee-documents", "recruitment", file) : cand?.resume_path ?? null;
    const row = { ...f, email: f.email || null, phone: f.phone || null, source: f.source || null, notes: f.notes || null, interview_at: f.interview_at ? new Date(f.interview_at).toISOString() : null, resume_path };
    unwrap(cand ? await supabase.from("candidates").update(row).eq("id", cand.id) : await supabase.from("candidates").insert(row));
  }, { success: cand ? "Candidate updated" : "Candidate added", invalidate: INV, onDone: onClose });
  const hireLink = `/employees/new?name=${encodeURIComponent(f.full_name)}&email=${encodeURIComponent(f.email)}&phone=${encodeURIComponent(f.phone)}`;
  return (
    <Modal open title={cand ? cand.full_name : "Add candidate"} onClose={onClose}>
      <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <Select className="md:col-span-2" label="Position *" required placeholder="Select" value={f.job_id} onChange={set("job_id")} options={jobs.map((j) => ({ value: j.id, label: `${j.title}${j.status !== "open" ? ` (${JOB_STATUS[j.status].label})` : ""}` }))} />
        <Input label="Full name *" required value={f.full_name} onChange={set("full_name")} />
        <Input label="Email" type="email" value={f.email} onChange={set("email")} />
        <Input label="Phone" value={f.phone} onChange={set("phone")} />
        <Input label="Source" value={f.source} onChange={set("source")} placeholder="LinkedIn, referral, Naukri…" />
        <Select label="Stage" value={f.stage} onChange={set("stage")} options={STAGES.map((x) => ({ value: x, label: titleCase(x) }))} />
        <Input label="Interview date & time" type="datetime-local" value={f.interview_at} onChange={set("interview_at")} />
        <div className="md:col-span-2"><label className="label" htmlFor="cv">Resume (PDF / image)</label><input id="cv" type="file" accept=".pdf,image/*" className="field" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          {cand?.resume_path && <button type="button" className="mt-1 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary hover:underline" onClick={() => openSignedFile("employee-documents", cand.resume_path!)}><Paperclip className="h-4 w-4" /> Open current resume</button>}</div>
        <Textarea className="md:col-span-2" label="Notes" rows={3} value={f.notes} onChange={set("notes")} />
        <div className="flex flex-wrap justify-end gap-2 md:col-span-2">
          {cand && f.stage === "hired" && <Link to={hireLink}><Button type="button" variant="secondary"><UserPlus className="h-4 w-4" /> Add as employee</Button></Link>}
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}

export default function Recruitment() {
  const depts = useDepartments();
  const [tab, setTab] = useTabParam<"positions" | "applications" | "interview">("positions");
  const [job, setJob] = useState<Job | "new" | null>(null);
  const [cand, setCand] = useState<Cand | "new" | null>(null);
  const [jobFilter, setJobFilter] = useState("");
  const jobs = useQuery({ queryKey: ["recruitment", "jobs"], queryFn: async () => unwrap(await supabase.from("job_openings").select("*").order("created_at", { ascending: false })) as Job[] });
  const cands = useQuery({ queryKey: ["recruitment", "candidates"], queryFn: async () => unwrap(await supabase.from("candidates").select("*").order("created_at", { ascending: false })) as Cand[] });
  const move = useAction(async ({ id, stage }: { id: string; stage: string }) => unwrap(await supabase.from("candidates").update({ stage }).eq("id", id)), { success: "Stage updated", invalidate: INV });

  const J = jobs.data ?? [], C = cands.data ?? [];
  const jobName = (id: string) => J.find((j) => j.id === id)?.title ?? "—";
  const openJobs = J.filter((j) => j.status === "open");
  const apps = C.filter((c) => !jobFilter || c.job_id === jobFilter);
  const interviews = C.filter((c) => c.stage === "interview").sort((a, b) => (a.interview_at ?? "9").localeCompare(b.interview_at ?? "9"));
  const stageSelect = (c: Cand) => (
    <select aria-label="Stage" value={c.stage} onClick={(e) => e.stopPropagation()} onChange={(e) => move.mutate({ id: c.id, stage: e.target.value })}
      className="h-9 rounded-md border border-line-strong bg-white px-2 text-sm">
      {STAGES.map((x) => <option key={x} value={x}>{titleCase(x)}</option>)}
    </select>
  );

  return (
    <Panel title="Recruitment" action={<div className="flex gap-2">
      {tab !== "positions" && <Button variant="secondary" onClick={() => setCand("new")} disabled={!J.length}><Plus className="h-4 w-4" /> Add Candidate</Button>}
      <Button onClick={() => setJob("new")}><Plus className="h-4 w-4" /> Create Position</Button>
    </div>}>
      <Tabs variant="underline" value={tab} onChange={setTab} tabs={[
        { id: "positions", label: `Open Positions (${openJobs.length})` }, { id: "applications", label: `Applications (${C.length})` }, { id: "interview", label: `Interview (${interviews.length})` },
      ]} />

      {tab === "positions" && (
        <DataTable rows={J} loading={jobs.isLoading} rowKey={(r) => r.id} onRowClick={setJob} empty={<Empty title="No positions yet" hint="Create a position, then add candidates to it." />} columns={[
          { key: "t", header: "Position", cell: (r) => <div><b>{r.title}</b><div className="text-xs text-muted">{r.positions} opening(s) · {titleCase(r.employment_type)}</div></div> },
          { key: "d", header: "Department", cell: (r) => depts.data?.find((d) => d.id === r.department_id)?.name ?? "—" },
          { key: "a", header: "Applications", cell: (r) => <button className="font-semibold text-primary hover:underline" onClick={(e) => { e.stopPropagation(); setJobFilter(r.id); setTab("applications"); }}>{C.filter((c) => c.job_id === r.id).length}</button> },
          { key: "s", header: "Status", cell: (r) => <Badge value={JOB_STATUS[r.status].tone} label={JOB_STATUS[r.status].label} /> },
        ]} />
      )}

      {tab === "applications" && (
        <>
          <div className="mb-3 max-w-xs"><Select label="Position" value={jobFilter} onChange={(e) => setJobFilter(e.target.value)} options={[{ value: "", label: "All positions" }, ...J.map((j) => ({ value: j.id, label: j.title }))]} /></div>
          <DataTable rows={apps} loading={cands.isLoading} rowKey={(r) => r.id} onRowClick={setCand} empty={<Empty title="No applications" />} columns={[
            { key: "n", header: "Candidate", cell: (r) => <div className="flex items-center gap-2"><Avatar name={r.full_name} size={32} /><div><b>{r.full_name}</b><div className="text-xs text-muted">{r.email ?? r.phone ?? ""}</div></div></div> },
            { key: "p", header: "Position", cell: (r) => jobName(r.job_id) },
            { key: "src", header: "Source", cell: (r) => r.source ?? "—" },
            { key: "d", header: "Applied", cell: (r) => fmtDate(r.created_at) },
            { key: "s", header: "Stage", cell: stageSelect },
          ]} />
        </>
      )}

      {tab === "interview" && (
        <DataTable rows={interviews} loading={cands.isLoading} rowKey={(r) => r.id} onRowClick={setCand} empty={<Empty title="No interviews scheduled" hint="Move a candidate to the Interview stage and set a time." />} columns={[
          { key: "n", header: "Candidate", cell: (r) => <div className="flex items-center gap-2"><Avatar name={r.full_name} size={32} /><b>{r.full_name}</b></div> },
          { key: "p", header: "Position", cell: (r) => jobName(r.job_id) },
          { key: "t", header: "Interview", cell: (r) => r.interview_at ? fmtDateTime(r.interview_at) : <span className="text-amber-700">Not scheduled</span> },
          { key: "s", header: "Stage", cell: (r) => <span className="flex items-center gap-2"><Badge value={STAGE_TONE[r.stage]} label={titleCase(r.stage)} />{stageSelect(r)}</span> },
        ]} />
      )}

      {job && <JobModal job={job === "new" ? undefined : job} onClose={() => setJob(null)} />}
      {cand && <CandidateModal cand={cand === "new" ? undefined : cand} jobs={J} defaultJob={jobFilter || undefined} onClose={() => setCand(null)} />}
    </Panel>
  );
}
