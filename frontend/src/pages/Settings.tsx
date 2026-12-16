import { useEffect, useMemo, useState } from "react";
import { rpc, supabase, unwrap } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useAction, useDepartments, useRegions, useSettings } from "../lib/data";
import { fmtDate, fmtMoney, titleCase } from "../lib/format";
import { Badge, Button, Card, Checkbox, Input, PageHeader, Spinner, Tabs } from "../components/ui";
import { CrudTable } from "../components/CrudTable";

type Tab = "company" | "regions" | "departments" | "designations" | "holidays" | "leave" | "kra" | "checklists" | "budgets";

const GROUPS: { title: string; keys: string[] }[] = [
  { title: "Company", keys: ["company_name", "legal_name", "address", "email", "phone", "website", "logo_url", "llpin", "gstin", "pan", "tan", "signatory_name", "signatory_designation", "emp_code_prefix"] },
  { title: "Attendance", keys: ["late_grace_minutes", "late_marks_per_half_day", "half_day_threshold_minutes", "wfh_days_per_month", "strict_attendance", "regularization_window_days"] },
  { title: "Employment", keys: ["probation_months", "notice_days_probation", "notice_days_confirmed", "comp_off_validity_days", "fnf_days", "salary_pay_day"] },
  { title: "Salary & statutory", keys: ["basic_pct_of_gross", "hra_pct_of_basic", "pf_employee_rate", "pf_employer_rate", "pf_wage_ceiling", "esi_employee_rate", "esi_employer_rate", "esi_wage_limit", "pt_amount", "pt_min_gross", "leave_encashment_divisor"] },
  { title: "KRA", keys: ["kra_score_cap", "kra_min_items", "kra_max_items", "kra_min_weight", "kra_max_weight"] },
  { title: "Reimbursement & insurance", keys: ["two_wheeler_rate_per_km", "four_wheeler_rate_per_km", "outstation_da_per_day", "hotel_limit_per_night", "mobile_internet_cap", "claim_window_days", "insurance_renewal_alert_days"] },
];

function CompanySettings() {
  const { isHr } = useAuth();
  const q = useSettings();
  const [f, setF] = useState<Record<string, any>>({});
  useEffect(() => { if (q.data) setF(q.data); }, [q.data]);
  const save = useAction(async () => {
    const payload: Record<string, any> = {};
    for (const g of GROUPS) for (const k of g.keys) if (k in f) {
      const orig = q.data?.[k];
      payload[k] = typeof orig === "number" ? Number(f[k]) : typeof orig === "boolean" ? !!f[k] : f[k] === "" ? null : f[k];
    }
    unwrap(await supabase.from("company_settings").update(payload).eq("id", 1));
  }, { success: "Settings saved", invalidate: [["company_settings"]] });
  if (q.isLoading) return <Spinner />;
  const known = new Set(GROUPS.flatMap((g) => g.keys));
  const extra = Object.keys(q.data ?? {}).filter((k) => !known.has(k) && !["id", "updated_at"].includes(k));
  const groups = extra.length ? [...GROUPS, { title: "Other", keys: extra }] : GROUPS;
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
      {groups.map((g) => (
        <Card key={g.title} title={g.title}>
          <div className="grid gap-4 md:grid-cols-3">
            {g.keys.filter((k) => k in f).map((k) => typeof q.data?.[k] === "boolean"
              ? <div key={k} className="flex items-end"><Checkbox label={titleCase(k)} checked={!!f[k]} onChange={(v) => setF({ ...f, [k]: v })} /></div>
              : <Input key={k} label={titleCase(k)} disabled={!isHr} type={typeof q.data?.[k] === "number" ? "number" : "text"} step="any" value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} className={k === "address" ? "md:col-span-3" : undefined} />)}
          </div>
        </Card>
      ))}
      {isHr && <div className="sticky bottom-4 flex justify-end"><Button type="submit" loading={save.isPending}>Save settings</Button></div>}
    </form>
  );
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function Settings() {
  const { isHr, isPayroll } = useAuth();
  const [tab, setTab] = useState<Tab>("company");
  const regions = useRegions();
  const depts = useDepartments();
  const regionOpts = useMemo(() => (regions.data ?? []).map((r) => ({ value: r.id, label: r.name })), [regions.data]);
  const deptOpts = useMemo(() => (depts.data ?? []).map((d) => ({ value: d.id, label: d.name })), [depts.data]);
  const year = new Date().getFullYear();
  const allocate = useAction((y: number) => rpc("allocate_leave_balances", { _year: y }), { success: "Leave balances allocated (carry-forward applied)" });

  return (
    <div>
      <PageHeader title="Settings" subtitle="HR rules, regions, holidays and master data" />
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: "company", label: "HR rules" }, { id: "regions", label: "Regions" }, { id: "departments", label: "Departments" }, { id: "designations", label: "Designations" },
        { id: "holidays", label: "Holidays" }, { id: "leave", label: "Leave types" }, { id: "kra", label: "KRA bands" }, { id: "checklists", label: "Checklists" },
        ...(isPayroll ? [{ id: "budgets" as Tab, label: "Budgets" }] : []),
      ]} />

      {tab === "company" && <CompanySettings />}

      {tab === "regions" && (
        <CrudTable table="regions" order="code" title="region" canEdit={isHr} defaults={{ currency: "INR", weekly_offs: "0", office_start_time: "10:00", office_end_time: "19:00", indian_statutory: true }}
          columns={[
            { key: "n", header: "Region", cell: (r) => <div><b>{String(r.name)}</b> <span className="text-xs text-subtle">{String(r.code)}</span>{r.is_default ? <Badge value="issued" label="Default" /> : null}</div> },
            { key: "t", header: "Timezone / currency", cell: (r) => `${r.timezone} · ${r.currency}` },
            { key: "o", header: "Weekly off", cell: (r) => (parseDays(r.weekly_offs)).map((d) => DAYS[d]).join(", ") || "—" },
            { key: "h", header: "Office hours", cell: (r) => `${String(r.office_start_time).slice(0, 5)}–${String(r.office_end_time).slice(0, 5)}` },
            { key: "s", header: "PF/ESIC", cell: (r) => (r.indian_statutory ? "Yes" : "No") },
          ]}
          fields={[
            { name: "code", label: "Code", required: true, placeholder: "IN" },
            { name: "name", label: "Name", required: true },
            { name: "timezone", label: "Timezone", required: true, placeholder: "Asia/Kolkata" },
            { name: "currency", label: "Currency", required: true },
            { name: "weekly_offs", label: "Weekly offs", hint: "Day numbers, 0 = Sunday … 6 = Saturday, e.g. 0,6" },
            { name: "off_saturdays", label: "Off Saturdays", hint: "e.g. 2,4 = 2nd & 4th Saturday" },
            { name: "office_start_time", label: "Office start", type: "time" },
            { name: "office_end_time", label: "Office end", type: "time" },
            { name: "indian_statutory", label: "Indian PF / ESIC / PT apply", type: "checkbox" },
            { name: "is_default", label: "Default region", type: "checkbox" },
          ]}
          transform={(row) => ({ ...row, weekly_offs: toPgArray(row.weekly_offs), off_saturdays: toPgArray(row.off_saturdays) })}
          display={(row) => ({ ...row, weekly_offs: parseDays(row.weekly_offs).join(","), off_saturdays: parseDays(row.off_saturdays).join(",") })} />
      )}

      {tab === "departments" && (
        <CrudTable table="departments" order="name" title="department" canEdit={isHr}
          columns={[{ key: "n", header: "Department", cell: (r) => <b>{String(r.name)}</b> }, { key: "d", header: "Description", cell: (r) => String(r.description ?? "—") }]}
          fields={[{ name: "name", label: "Name", required: true }, { name: "description", label: "Description", type: "textarea" }]} />
      )}

      {tab === "designations" && (
        <CrudTable table="designations" order="title" title="designation" canEdit={isHr}
          columns={[{ key: "t", header: "Designation", cell: (r) => <b>{String(r.title)}</b> }, { key: "d", header: "Department", cell: (r) => depts.data?.find((d) => d.id === r.department_id)?.name ?? "Any" }]}
          fields={[{ name: "title", label: "Title", required: true }, { name: "department_id", label: "Department", type: "select", options: deptOpts }]} />
      )}

      {tab === "holidays" && (
        <CrudTable table="holidays" order="holiday_date" title="holiday" canEdit={isHr} filter={(q) => q.gte("holiday_date", `${year - 1}-01-01`)}
          columns={[
            { key: "d", header: "Date", cell: (r) => fmtDate(r.holiday_date as string, "EEE, dd MMM yyyy") },
            { key: "n", header: "Holiday", cell: (r) => <b>{String(r.name)}</b> },
            { key: "r", header: "Region", cell: (r) => regions.data?.find((x) => x.id === r.region_id)?.name ?? "All regions" },
            { key: "o", header: "Optional", cell: (r) => (r.is_optional ? "Yes" : "—") },
          ]}
          fields={[
            { name: "holiday_date", label: "Date", type: "date", required: true },
            { name: "name", label: "Name", required: true },
            { name: "region_id", label: "Region (blank = all)", type: "select", options: regionOpts },
            { name: "is_optional", label: "Optional holiday", type: "checkbox" },
            { name: "note", label: "Note" },
          ]} />
      )}

      {tab === "leave" && (
        <>
          {isHr && (
            <Card className="mb-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm">Allocate yearly balances for every employee (pro-rata for new joiners, EL carry-forward up to 30). Safe to run again.</p>
                <div className="flex gap-2">
                  <Button variant="secondary" loading={allocate.isPending} onClick={() => allocate.mutate(year)}>Allocate {year}</Button>
                  <Button variant="secondary" loading={allocate.isPending} onClick={() => allocate.mutate(year + 1)}>Allocate {year + 1}</Button>
                </div>
              </div>
            </Card>
          )}
          <CrudTable table="leave_types" order="sort_order" title="leave type" canEdit={isHr}
            columns={[
              { key: "c", header: "Leave", cell: (r) => <div><b>{String(r.name)}</b> <span className="text-xs text-subtle">{String(r.code)}</span></div> },
              { key: "q", header: "Quota", cell: (r) => (r.annual_quota != null ? `${Number(r.annual_quota)} / yr` : "—") + (r.accrual_per_month ? ` · ${Number(r.accrual_per_month)}/mo` : "") },
              { key: "r", header: "Rules", cell: (r) => <span className="text-xs">{[r.max_consecutive_days && `max ${r.max_consecutive_days} in a row`, Number(r.min_notice_days) && `${r.min_notice_days}d notice`, r.certificate_after_days != null && `cert > ${r.certificate_after_days}d`, !r.allowed_in_probation && "after confirmation", r.carry_forward && `carry ${r.max_carry_forward ?? "∞"}`, r.encashable_at_exit && "encashable", r.eligible_gender && `${r.eligible_gender} only`].filter(Boolean).join(" · ")}</span> },
              { key: "p", header: "Paid", cell: (r) => (r.is_paid ? "Yes" : "No") },
              { key: "a", header: "Active", cell: (r) => (r.is_active ? "Yes" : "No") },
            ]}
            fields={[
              { name: "code", label: "Code", required: true }, { name: "name", label: "Name", required: true },
              { name: "annual_quota", label: "Annual quota (days)", type: "number" }, { name: "accrual_per_month", label: "Accrual per month", type: "number" },
              { name: "max_consecutive_days", label: "Max consecutive days", type: "number" }, { name: "min_notice_days", label: "Min notice days", type: "number" },
              { name: "notice_applies_from_days", label: "Notice applies from (days)", type: "number" }, { name: "certificate_after_days", label: "Certificate after (days)", type: "number" },
              { name: "max_carry_forward", label: "Max carry forward", type: "number" }, { name: "sort_order", label: "Order", type: "number" },
              { name: "eligible_gender", label: "Gender", type: "select", options: ["male", "female", "other"].map((g) => ({ value: g, label: titleCase(g) })) },
              { name: "is_paid", label: "Paid leave", type: "checkbox" }, { name: "carry_forward", label: "Carry forward", type: "checkbox" },
              { name: "encashable_at_exit", label: "Encashable at exit", type: "checkbox" }, { name: "allow_half_day", label: "Half day allowed", type: "checkbox" },
              { name: "allowed_in_probation", label: "Allowed in probation", type: "checkbox" }, { name: "counts_calendar_days", label: "Counts calendar days", type: "checkbox" },
              { name: "is_comp_off", label: "Comp off type", type: "checkbox" }, { name: "is_active", label: "Active", type: "checkbox" },
              { name: "description", label: "Description", type: "textarea" },
            ]} />
        </>
      )}

      {tab === "kra" && (
        <CrudTable table="kra_rating_bands" order="min_score" title="rating band" canEdit={isHr}
          columns={[
            { key: "s", header: "From score", cell: (r) => <b>{Number(r.min_score)}</b> },
            { key: "r", header: "Rating", cell: (r) => String(r.rating) },
            { key: "i", header: "Increment", cell: (r) => (r.increment_min_pct != null ? `${Number(r.increment_min_pct)}–${Number(r.increment_max_pct)}%` : "—") },
            { key: "p", header: "PIP", cell: (r) => (r.triggers_pip ? <Badge value="rejected" label="Triggers PIP" /> : "—") },
          ]}
          fields={[
            { name: "min_score", label: "Minimum score", type: "number", required: true }, { name: "rating", label: "Rating", required: true },
            { name: "increment_min_pct", label: "Increment min %", type: "number" }, { name: "increment_max_pct", label: "Increment max %", type: "number" },
            { name: "sort_order", label: "Order", type: "number" }, { name: "triggers_pip", label: "Triggers PIP", type: "checkbox" },
          ]} />
      )}

      {tab === "checklists" && (
        <CrudTable table="checklist_templates" order="sort_order" title="checklist item" canEdit={isHr} defaults={{ kind: "joining", is_active: true, responsible: "HR" }}
          columns={[
            { key: "k", header: "Checklist", cell: (r) => <Badge value={r.kind === "exit" ? "on_notice" : "issued"} label={titleCase(r.kind as string)} /> },
            { key: "l", header: "Item", cell: (r) => <div><b>{String(r.label)}</b><div className="text-xs text-subtle">{String(r.item_key)}</div></div> },
            { key: "r", header: "Responsible", cell: (r) => String(r.responsible) },
            { key: "a", header: "Active", cell: (r) => (r.is_active ? "Yes" : "No") },
          ]}
          fields={[
            { name: "kind", label: "Checklist", type: "select", required: true, options: [{ value: "joining", label: "Joining" }, { value: "exit", label: "Exit" }] },
            { name: "item_key", label: "Key", required: true, hint: "lowercase_with_underscores" }, { name: "label", label: "Label", required: true },
            { name: "responsible", label: "Responsible", required: true, hint: "HR, IT / Admin, Accounts, Manager, Employee" },
            { name: "sort_order", label: "Order", type: "number" }, { name: "is_active", label: "Active", type: "checkbox" },
          ]} />
      )}

      {tab === "budgets" && (
        <CrudTable table="budgets" order="month" ascending={false} title="budget" canEdit={isPayroll} defaults={{ category: "Salary & Payroll" }}
          columns={[
            { key: "m", header: "Month", cell: (r) => fmtDate(r.month as string, "MMM yyyy") },
            { key: "c", header: "Category", cell: (r) => String(r.category) },
            { key: "a", header: "Budget", cell: (r) => fmtMoney(r.amount as number) },
            { key: "o", header: "Actual override", cell: (r) => fmtMoney(r.actual_override as number) },
          ]}
          fields={[
            { name: "month", label: "Month (first day)", type: "date", required: true, hint: "Use the 1st of the month" },
            { name: "category", label: "Category", type: "select", required: true, options: ["Salary & Payroll", "Assets", "Reimbursements / Operations", "Insurance", "Other Expenses"].map((c) => ({ value: c, label: c })) },
            { name: "amount", label: "Budget amount", type: "number", required: true },
            { name: "actual_override", label: "Actual (Other Expenses only)", type: "number" },
          ]} />
      )}
    </div>
  );
}

function parseDays(v: unknown): number[] {
  if (Array.isArray(v)) return v.map(Number);
  if (typeof v === "string") return v.replace(/[{}\s]/g, "").split(",").filter(Boolean).map(Number);
  return [];
}
function toPgArray(v: unknown): number[] {
  return parseDays(v).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
}
