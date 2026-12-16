import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { supabase, unwrap } from "../lib/supabase";
import { useAction } from "../lib/data";
import { Button, Checkbox, DataTable, Input, Modal, Select, Textarea, type Column } from "./ui";

export interface CrudField {
  name: string;
  label: string;
  type?: "text" | "number" | "date" | "time" | "datetime" | "textarea" | "select" | "checkbox" | "email";
  options?: { value: string; label: string }[];
  required?: boolean;
  placeholder?: string;
  hint?: string;
  full?: boolean;
  /** Never sent on save (generated / computed columns). */
  readOnly?: boolean;
}

type Row = Record<string, unknown> & { id?: string };

/** timestamptz → "YYYY-MM-DDTHH:mm" in the browser's local time for <input type="datetime-local">. */
function toLocalInput(v: unknown) {
  if (!v) return "";
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * A config-driven table with add / edit / delete for simple master data.
 * RLS on the server decides who may write; `canEdit` only hides the buttons.
 */
export function CrudTable({ table, select = "*", order, ascending = true, filter, columns, fields, canEdit, title, defaults, pk = "id", source, extraActions, transform, display }: {
  table: string;
  select?: string;
  order: string;
  ascending?: boolean;
  filter?: (q: any) => any;
  columns: Column<Row>[];
  fields: CrudField[];
  canEdit: boolean;
  title: string;
  defaults?: Row;
  pk?: string;
  /** Read from a view but write to `table`. */
  source?: string;
  extraActions?: (r: Row) => ReactNode;
  /** Adjust the payload just before it is saved (e.g. "0,6" → [0, 6]). */
  transform?: (payload: Row) => Row;
  /** Adjust a row before it is shown in the edit form. */
  display?: (row: Row) => Row;
}) {
  const key = ["crud", source ?? table, select, order, filter?.toString()];
  const list = useQuery({
    queryKey: key,
    queryFn: async () => {
      let q = supabase.from(source ?? table).select(select).order(order, { ascending });
      if (filter) q = filter(q);
      return unwrap(await q) as unknown as Row[];
    },
  });
  const [editing, setEditing] = useState<Row | null>(null);

  const save = useAction(async (row: Row) => {
    let payload: Row = {};
    for (const f of fields) {
      if (f.readOnly) continue;
      let v = row[f.name];
      if (v === "" || v === undefined) v = null;
      if (f.type === "number" && v !== null) v = Number(v);
      if (f.type === "checkbox") v = !!v;
      if (f.type === "datetime" && v !== null) v = new Date(String(v)).toISOString();
      payload[f.name] = v;
    }
    if (transform) payload = transform(payload);
    const id = row[pk] as string | undefined;
    const isNew = !editing || editing.__new;
    if (!isNew && id) unwrap(await supabase.from(table).update(payload).eq(pk, id));
    else unwrap(await supabase.from(table).insert(pk !== "id" ? { ...payload, [pk]: row[pk] } : payload));
  }, { success: "Saved", invalidate: [key, ["lookup", table]], onDone: () => setEditing(null) });

  const remove = useAction(async (row: Row) => {
    unwrap(await supabase.from(table).delete().eq(pk, row[pk] as string));
  }, { success: "Deleted", invalidate: [key, ["lookup", table]] });

  const cols: Column<Row>[] = canEdit ? [...columns, {
    key: "_actions", header: "", className: "w-28 text-right",
    cell: (r) => (
      <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        {extraActions?.(r)}
        <button aria-label="Edit" onClick={() => setEditing(display ? display({ ...r }) : { ...r })} className="flex h-11 w-11 items-center justify-center rounded-md text-accent hover:bg-surface"><Pencil className="h-4 w-4" /></button>
        <button aria-label="Delete" onClick={() => confirm("Delete this record?") && remove.mutate(r)} className="flex h-11 w-11 items-center justify-center rounded-md text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>
      </div>
    ),
  }] : columns;

  return (
    <div>
      {canEdit && (
        <div className="mb-3 flex justify-end">
          <Button onClick={() => setEditing({ ...(defaults ?? {}), __new: true })}><Plus className="h-4 w-4" /> Add</Button>
        </div>
      )}
      <DataTable rows={list.data} columns={cols} loading={list.isLoading} rowKey={(r) => String(r[pk])} />
      <Modal open={!!editing} onClose={() => setEditing(null)} title={`${editing?.__new ? "Add" : "Edit"} ${title}`} wide={fields.length > 6}>
        {editing && (
          <form className="grid gap-4 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(editing); }}>
            {pk !== "id" && !!editing.__new && !fields.some((f) => f.name === pk) && (
              <Input label={pk} required value={String(editing[pk] ?? "")} onChange={(e) => setEditing({ ...editing, [pk]: e.target.value })} />
            )}
            {fields.map((f) => {
              const v = editing[f.name];
              const set = (val: unknown) => setEditing({ ...editing, [f.name]: val });
              const cls = f.full || f.type === "textarea" ? "md:col-span-2" : undefined;
              if (f.type === "select") return <Select key={f.name} className={cls} label={f.label} hint={f.hint} required={f.required} disabled={f.readOnly} placeholder={f.required ? undefined : "—"} options={f.options ?? []} value={String(v ?? "")} onChange={(e) => set(e.target.value)} />;
              if (f.type === "textarea") return <Textarea key={f.name} className={cls} label={f.label} hint={f.hint} required={f.required} disabled={f.readOnly} rows={6} value={String(v ?? "")} onChange={(e) => set(e.target.value)} />;
              if (f.type === "checkbox") return <div key={f.name} className={cls}><Checkbox label={f.label} checked={!!v} onChange={set} /></div>;
              if (f.type === "datetime") return <Input key={f.name} className={cls} label={f.label} hint={f.hint} type="datetime-local" required={f.required} value={toLocalInput(v)} onChange={(e) => set(e.target.value)} />;
              return <Input key={f.name} className={cls} label={f.label} hint={f.hint} type={f.type ?? "text"} step={f.type === "number" ? "any" : undefined} required={f.required} disabled={f.readOnly} placeholder={f.placeholder} value={v === null || v === undefined ? "" : String(v)} onChange={(e) => set(e.target.value)} />;
            })}
            <div className="flex justify-end gap-2 md:col-span-2">
              <Button type="button" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
              <Button type="submit" loading={save.isPending}>Save</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
