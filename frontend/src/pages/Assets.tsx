import { useMemo } from "react";
import { useEmployees, empName } from "../lib/data";
import { fmtDate, fmtMoney, titleCase } from "../lib/format";
import { Badge, PageHeader } from "../components/ui";
import { CrudTable } from "../components/CrudTable";

export const ASSET_TYPES = ["Laptop", "Desktop", "Monitor", "Mobile Phone", "SIM Card", "Keyboard / Mouse", "Headset", "ID Card", "Access Card", "Other"];
const STATUSES = ["in_stock", "issued", "returned", "damaged", "lost"];

export default function Assets() {
  const emps = useEmployees(true);
  const empOptions = useMemo(() => (emps.data ?? []).map((e) => ({ value: e.id, label: `${e.full_name} (${e.emp_code})` })), [emps.data]);
  return (
    <div>
      <PageHeader title="Assets" subtitle="Company equipment issued to employees. Unreturned assets are recovered in the FnF." />
      <CrudTable table="assets" order="asset_tag" title="asset" canEdit defaults={{ status: "in_stock", asset_type: "Laptop" }}
        columns={[
          { key: "t", header: "Tag", cell: (r) => <b>{String(r.asset_tag)}</b> },
          { key: "ty", header: "Type", cell: (r) => <div>{String(r.asset_type)}<div className="text-xs text-subtle">{String(r.brand_model ?? "")}</div></div> },
          { key: "sn", header: "Serial", cell: (r) => String(r.serial_number ?? "—") },
          { key: "s", header: "Status", cell: (r) => <Badge value={r.status as string} /> },
          { key: "a", header: "Assigned to", cell: (r) => r.assigned_to ? empName(emps.data, r.assigned_to as string) : "—" },
          { key: "i", header: "Issued", cell: (r) => fmtDate(r.issue_date as string) },
          { key: "c", header: "Cost", cell: (r) => fmtMoney(r.purchase_cost as number) },
        ]}
        fields={[
          { name: "asset_tag", label: "Asset tag", required: true, placeholder: "BTX-LAP-001" },
          { name: "asset_type", label: "Type", type: "select", required: true, options: ASSET_TYPES.map((t) => ({ value: t, label: t })) },
          { name: "brand_model", label: "Brand / model" },
          { name: "serial_number", label: "Serial number" },
          { name: "purchase_date", label: "Purchase date", type: "date" },
          { name: "purchase_cost", label: "Purchase cost", type: "number" },
          { name: "status", label: "Status", type: "select", required: true, options: STATUSES.map((s) => ({ value: s, label: titleCase(s) })) },
          { name: "assigned_to", label: "Assigned to", type: "select", options: empOptions },
          { name: "issue_date", label: "Issue date", type: "date" },
          { name: "condition_at_issue", label: "Condition at issue" },
          { name: "return_date", label: "Return date", type: "date" },
          { name: "condition_at_return", label: "Condition at return" },
          { name: "remarks", label: "Remarks", type: "textarea" },
        ]} />
    </div>
  );
}
