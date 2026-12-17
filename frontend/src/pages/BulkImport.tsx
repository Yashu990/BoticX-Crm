import { useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ChevronRight, Download, Upload, XCircle } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useDepartments, useDesignations, useEmployees, useRegions } from "../lib/data";
import { Button, DataTable, Panel, useToast } from "../components/ui";
import { downloadCsv } from "./Reports";
import { EMPLOYMENT_TYPES } from "./Employees";

const COLUMNS = ["full_name", "email", "phone", "date_of_joining", "department", "designation", "region_code", "employment_type", "gender", "date_of_birth", "reporting_manager_email", "emp_code"];
const REQUIRED = ["full_name", "email", "date_of_joining", "region_code"];

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

interface Row { n: number; data: Record<string, string>; errors: string[]; payload?: Record<string, unknown>; result?: string; ok?: boolean }

export default function BulkImport() {
  const regions = useRegions();
  const depts = useDepartments();
  const desigs = useDesignations();
  const emps = useEmployees(true);
  const qc = useQueryClient();
  const toast = useToast();
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);

  const template = () => downloadCsv("employee-import-template.csv", COLUMNS,
    [["Rohan Kumar", "rohan@company.com", "+91 98765 43210", "2026-12-21", "Technology", "Developer", "IN", "full_time", "male", "1997-04-12", "", ""]]);

  const read = async (file: File) => {
    const [head, ...body] = parseCsv(await file.text());
    const cols = head.map((h) => h.trim().toLowerCase());
    const missing = REQUIRED.filter((c) => !cols.includes(c));
    if (missing.length) { toast.err(`Missing column(s): ${missing.join(", ")}. Download the template.`); return; }
    const seen = new Set<string>();
    setRows(body.map((cells, i) => {
      const data: Record<string, string> = {};
      cols.forEach((c, j) => (data[c] = (cells[j] ?? "").trim()));
      const errors: string[] = [];
      for (const c of REQUIRED) if (!data[c]) errors.push(`${c} is required`);
      const email = data.email.toLowerCase();
      if (email && !/\S+@\S+\.\S+/.test(email)) errors.push("email is not valid");
      if (seen.has(email)) errors.push("email repeated in file");
      if (emps.data?.some((e) => e.email.toLowerCase() === email)) errors.push("email already exists");
      seen.add(email);
      if (data.date_of_joining && !/^\d{4}-\d{2}-\d{2}$/.test(data.date_of_joining)) errors.push("date_of_joining must be YYYY-MM-DD");
      if (data.date_of_birth && !/^\d{4}-\d{2}-\d{2}$/.test(data.date_of_birth)) errors.push("date_of_birth must be YYYY-MM-DD");
      const region = regions.data?.find((r) => r.code.toLowerCase() === data.region_code?.toLowerCase());
      if (data.region_code && !region) errors.push(`unknown region ${data.region_code}`);
      const dept = data.department ? depts.data?.find((d) => d.name.toLowerCase() === data.department.toLowerCase()) : undefined;
      if (data.department && !dept) errors.push(`unknown department ${data.department}`);
      const desig = data.designation ? desigs.data?.find((d) => d.title.toLowerCase() === data.designation.toLowerCase()) : undefined;
      if (data.designation && !desig) errors.push(`unknown designation ${data.designation}`);
      const mgr = data.reporting_manager_email ? emps.data?.find((e) => e.email.toLowerCase() === data.reporting_manager_email.toLowerCase()) : undefined;
      if (data.reporting_manager_email && !mgr) errors.push("reporting manager not found");
      const type = data.employment_type || "full_time";
      if (!EMPLOYMENT_TYPES.includes(type)) errors.push(`employment_type must be ${EMPLOYMENT_TYPES.join(" / ")}`);
      if (data.gender && !["male", "female", "other"].includes(data.gender.toLowerCase())) errors.push("gender must be male / female / other");
      const parts = (data.full_name ?? "").split(/\s+/);
      return {
        n: i + 2, data, errors,
        payload: {
          first_name: parts[0], last_name: parts.slice(1).join(" ") || null, email, phone: data.phone || null, date_of_joining: data.date_of_joining,
          region_id: region?.id, department_id: dept?.id ?? null, designation_id: desig?.id ?? null, reporting_manager_id: mgr?.id ?? null,
          employment_type: type, gender: data.gender?.toLowerCase() || null, date_of_birth: data.date_of_birth || null, ...(data.emp_code ? { emp_code: data.emp_code } : {}),
        },
      };
    }));
  };

  const valid = rows.filter((r) => !r.errors.length && !r.ok);
  const run = async () => {
    setBusy(true);
    const out = [...rows];
    for (const r of out) {
      if (r.errors.length || r.ok) continue;
      const res = await supabase.from("employees").insert(r.payload!);
      r.ok = !res.error; r.result = res.error ? res.error.message : "Imported";
      setRows([...out]);
    }
    setBusy(false);
    ["employees", "employees-lite", "hr_actions", "overview_dashboard"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    toast.ok(`${out.filter((r) => r.ok).length} employee(s) imported`);
  };

  return (
    <div className="space-y-5">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-sm text-muted"><Link to="/employees" className="hover:text-primary">Employees</Link><ChevronRight className="h-4 w-4" aria-hidden /><span className="font-semibold text-ink">Bulk Import</span></nav>
      <Panel title="Bulk Import" action={<Button variant="secondary" onClick={template}><Download className="h-4 w-4" /> Download template</Button>}>
        <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm text-muted">
          <li>Download the template and fill one employee per row. Required: {REQUIRED.join(", ")}.</li>
          <li>Department, designation and region must match Settings exactly. Dates as YYYY-MM-DD. Leave emp_code blank to auto-number.</li>
          <li>Upload the file, check the preview, then import. Rows with errors are skipped.</li>
        </ol>
        <label className="flex min-h-24 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-line-strong p-6 text-sm font-semibold text-primary hover:bg-surface/50">
          <Upload className="h-6 w-6" aria-hidden /> Choose CSV file
          <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ""; }} />
        </label>
      </Panel>
      {rows.length > 0 && (
        <Panel title={`Preview · ${rows.length} row(s), ${rows.filter((r) => r.errors.length).length} with errors`}
          action={<Button onClick={run} loading={busy} disabled={!valid.length}>Import {valid.length} employee(s)</Button>}>
          <DataTable rows={rows} rowKey={(r) => String(r.n)} columns={[
            { key: "n", header: "Row", cell: (r) => r.n },
            { key: "name", header: "Name", cell: (r) => <b>{r.data.full_name}</b> },
            { key: "e", header: "Email", cell: (r) => r.data.email },
            { key: "d", header: "Department", cell: (r) => r.data.department || "—" },
            { key: "j", header: "Joining", cell: (r) => r.data.date_of_joining },
            { key: "s", header: "Check", cell: (r) => r.ok ? <span className="inline-flex items-center gap-1 text-green-700"><CheckCircle2 className="h-4 w-4" /> Imported</span>
              : r.errors.length || r.result ? <span className="inline-flex items-start gap-1 text-red-600"><XCircle className="mt-0.5 h-4 w-4 shrink-0" />{r.result ?? r.errors.join("; ")}</span>
              : <span className="text-muted">Ready</span> },
          ]} />
        </Panel>
      )}
    </div>
  );
}
