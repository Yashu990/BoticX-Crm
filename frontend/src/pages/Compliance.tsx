import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { rpc, supabase, unwrap } from "../lib/supabase";
import { useAction } from "../lib/data";
import { fmtDate, titleCase } from "../lib/format";
import { Badge, Button, DataTable, Empty, PageHeader, Tabs } from "../components/ui";
import { CrudTable } from "../components/CrudTable";

export default function Compliance() {
  const [tab, setTab] = useState<"calendar" | "items">("calendar");
  const q = useQuery({ queryKey: ["compliance"], enabled: tab === "calendar", queryFn: async () => unwrap(await supabase.from("compliance_calendar").select("*").order("next_due_date", { nullsFirst: false })) as any[] });
  const done = useAction((id: string) => rpc("mark_compliance_done", { _item_id: id }), { success: "Marked done for this period", invalidate: [["compliance"]] });
  return (
    <div>
      <PageHeader title="Compliance calendar" subtitle="PF, ESIC, TDS, GST, LLP filings and other statutory due dates" />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "calendar", label: "Upcoming" }, { id: "items", label: "Manage items" }]} />
      {tab === "calendar" ? (
        <DataTable rows={q.data} loading={q.isLoading} rowKey={(r) => r.id} empty={<Empty title="No compliance items" />} columns={[
          { key: "n", header: "Compliance", cell: (r) => <div><b>{r.name}</b><div className="text-xs text-subtle">{r.authority}</div></div> },
          { key: "f", header: "Frequency", cell: (r) => titleCase(r.frequency) },
          { key: "r", header: "Responsible", cell: (r) => r.responsible ?? "—" },
          { key: "d", header: "Next due", cell: (r) => <div>{fmtDate(r.next_due_date)}{r.days_left != null && <div className="text-xs text-subtle">{r.days_left < 0 ? `${-r.days_left} days overdue` : `in ${r.days_left} days`}</div>}</div> },
          { key: "a", header: "Alert", cell: (r) => r.alert ? <Badge value={r.days_left <= 7 ? "rejected" : r.days_left <= 30 ? "pending" : "draft"} label={r.alert} /> : "—" },
          { key: "l", header: "Last done", cell: (r) => fmtDate(r.last_completed_on) },
          { key: "x", header: "", className: "text-right", cell: (r) => <Button variant="secondary" loading={done.isPending && done.variables === r.id} onClick={() => done.mutate(r.id)}>Mark done</Button> },
        ]} />
      ) : (
        <CrudTable table="compliance_items" order="sort_order" title="compliance item" canEdit defaults={{ frequency: "monthly", is_active: true }}
          columns={[
            { key: "n", header: "Name", cell: (r) => <b>{String(r.name)}</b> },
            { key: "f", header: "Frequency", cell: (r) => titleCase(r.frequency as string) },
            { key: "d", header: "Due", cell: (r) => [r.due_day && `day ${r.due_day}`, r.due_month && `month ${r.due_month}`].filter(Boolean).join(", ") || "—" },
            { key: "a", header: "Active", cell: (r) => (r.is_active ? "Yes" : "No") },
          ]}
          fields={[
            { name: "name", label: "Name", required: true, full: true },
            { name: "authority", label: "Authority" },
            { name: "frequency", label: "Frequency", type: "select", required: true, options: ["monthly", "annual", "as_applicable"].map((v) => ({ value: v, label: titleCase(v) })) },
            { name: "due_day", label: "Due day (1–31)", type: "number" },
            { name: "due_month", label: "Due month (annual, 1–12)", type: "number" },
            { name: "responsible", label: "Responsible" },
            { name: "sort_order", label: "Order", type: "number" },
            { name: "is_active", label: "Active", type: "checkbox" },
            { name: "remarks", label: "Remarks", type: "textarea" },
          ]} />
      )}
    </div>
  );
}
