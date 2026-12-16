import { fmtDateTime } from "../lib/format";
import { Badge, PageHeader } from "../components/ui";
import { CrudTable } from "../components/CrudTable";

export default function Announcements() {
  return (
    <div>
      <PageHeader title="Announcements" subtitle="Shown on everyone's dashboard. Pinned posts stay on top." />
      <CrudTable table="announcements" order="publish_at" ascending={false} title="announcement" canEdit defaults={{ is_pinned: false, publish_at: new Date().toISOString() }}
        columns={[
          { key: "t", header: "Title", cell: (r) => <div><b>{String(r.title)}</b><div className="line-clamp-1 max-w-md text-xs text-subtle">{String(r.body)}</div></div> },
          { key: "p", header: "Pinned", cell: (r) => r.is_pinned ? <Badge value="issued" label="Pinned" /> : "—" },
          { key: "d", header: "Publish", cell: (r) => fmtDateTime(r.publish_at as string) },
          { key: "x", header: "Expires", cell: (r) => fmtDateTime(r.expires_at as string) },
        ]}
        fields={[
          { name: "title", label: "Title", required: true, full: true },
          { name: "body", label: "Message", type: "textarea", required: true },
          { name: "publish_at", label: "Publish at", type: "datetime" },
          { name: "expires_at", label: "Expires at", type: "datetime" },
          { name: "is_pinned", label: "Pin to top", type: "checkbox" },
        ]} />
    </div>
  );
}
