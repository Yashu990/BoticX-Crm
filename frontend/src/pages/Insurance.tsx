import { useMemo } from "react";
import { useAuth } from "../lib/auth";
import { useEmployees } from "../lib/data";
import { fmtDate, fmtMoney } from "../lib/format";
import { Badge, PageHeader } from "../components/ui";
import { CrudTable } from "../components/CrudTable";

const TYPES = ["Group Health (GMC)", "Group Personal Accident (GPA)", "Term Life", "Other"];

export default function Insurance() {
  const { isHr } = useAuth();
  const emps = useEmployees();
  const empOptions = useMemo(() => (emps.data ?? []).map((e) => ({ value: e.id, label: `${e.full_name} (${e.emp_code})` })), [emps.data]);
  return (
    <div>
      <PageHeader title="Insurance" subtitle="Policy register with renewal alerts 30 days before expiry" />
      <CrudTable table="insurance_policies" source="insurance_register" order="end_date" title="policy" canEdit={isHr} defaults={{ employer_share_pct: 100, policy_type: TYPES[0] }}
        columns={[
          { key: "e", header: "Employee", cell: (r) => <div><b>{String(r.full_name)}</b><div className="text-xs text-subtle">{String(r.emp_code)}</div></div> },
          { key: "t", header: "Policy", cell: (r) => <div>{String(r.policy_type)}<div className="text-xs text-subtle">{[r.insurer, r.policy_number].filter(Boolean).join(" · ")}</div></div> },
          { key: "si", header: "Sum insured", cell: (r) => fmtMoney(r.sum_insured as number) },
          { key: "p", header: "Premium / employer", cell: (r) => <div>{fmtMoney(r.annual_premium as number)}<div className="text-xs text-subtle">Employer {fmtMoney(r.employer_cost as number)}</div></div> },
          { key: "d", header: "Valid till", cell: (r) => fmtDate(r.end_date as string) },
          { key: "s", header: "Renewal", cell: (r) => <Badge value={String(r.renewal_status)} /> },
        ]}
        fields={[
          { name: "employee_id", label: "Employee", type: "select", required: true, options: empOptions },
          { name: "policy_type", label: "Policy type", type: "select", required: true, options: TYPES.map((t) => ({ value: t, label: t })) },
          { name: "insurer", label: "Insurer" },
          { name: "policy_number", label: "Policy number" },
          { name: "sum_insured", label: "Sum insured", type: "number" },
          { name: "annual_premium", label: "Annual premium", type: "number" },
          { name: "employer_share_pct", label: "Employer share %", type: "number" },
          { name: "start_date", label: "Start date", type: "date" },
          { name: "end_date", label: "End date", type: "date" },
          { name: "dependents_covered", label: "Dependents covered" },
          { name: "nominee", label: "Nominee" },
          { name: "ecard_issued", label: "E-card issued", type: "checkbox" },
          { name: "remarks", label: "Remarks", type: "textarea" },
        ]} />
    </div>
  );
}
