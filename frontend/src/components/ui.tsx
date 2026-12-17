import { createContext, useCallback, useContext, useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import clsx from "clsx";
import { Loader2, X, CheckCircle2, AlertCircle, Inbox } from "lucide-react";
import { titleCase } from "../lib/format";

/* ---------- Button ---------- */
type Variant = "primary" | "secondary" | "ghost" | "danger";
export function Button({ variant = "primary", loading, className, children, disabled, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean }) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={clsx(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold transition-all duration-200 ease-brand disabled:cursor-not-allowed disabled:opacity-50",
        variant === "primary" && "bg-primary text-on-primary hover:bg-primary-hover",
        variant === "secondary" && "bg-white text-accent shadow-elevated hover:bg-surface",
        variant === "ghost" && "text-accent hover:bg-surface",
        variant === "danger" && "bg-red-600 text-white hover:bg-red-700",
        className,
      )}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

/* ---------- Layout bits ---------- */
export function Card({ title, action, children, className }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={clsx("rounded-lg bg-white p-5 shadow-card", className)}>
      {(title || action) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="text-base font-bold text-accent">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[28px] font-bold leading-tight tracking-[-0.4px] text-ink md:text-[34px]">{title}</h1>
        {subtitle && <p className="mt-1 text-subtle">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, icon }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="rounded-lg bg-white p-5 shadow-card">
      <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-subtle">
        {label}{icon && <span className="text-primary">{icon}</span>}
      </div>
      <div className="mt-2 text-3xl font-bold text-ink">{value}</div>
      {hint && <div className="mt-1 text-xs text-subtle">{hint}</div>}
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange, variant = "pill" }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (v: T) => void; variant?: "pill" | "underline" }) {
  if (variant === "underline") return (
    <div role="tablist" className="mb-4 flex gap-6 overflow-x-auto border-b border-line-strong">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={clsx("-mb-px min-h-11 whitespace-nowrap border-b-2 text-sm font-semibold transition-colors duration-200 ease-brand",
            value === t.id ? "border-primary text-primary" : "border-transparent text-muted hover:text-ink")}>
          {t.label}
        </button>
      ))}
    </div>
  );
  return (
    <div role="tablist" className="mb-5 flex gap-1 overflow-x-auto rounded-xl bg-surface p-1">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={clsx("min-h-10 whitespace-nowrap rounded-xl px-4 text-sm font-semibold transition-all duration-200 ease-brand",
            value === t.id ? "bg-white text-primary shadow-card" : "text-accent hover:bg-white/60")}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Panel with a title row and an optional action on the right (HR screens). */
export function Panel({ title, action, children, className }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={clsx("rounded-lg bg-white p-5 shadow-card", className)}>
      {(title || action) && <div className="mb-4 flex flex-wrap items-center justify-between gap-3">{title && <h2 className="text-lg font-bold text-ink">{title}</h2>}{action}</div>}
      {children}
    </section>
  );
}

/* ---------- Form fields ---------- */
let fieldSeq = 0;
function useFieldId(id?: string) {
  const [v] = useState(() => id ?? `f${++fieldSeq}`);
  return v;
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode; className?: string }) {
  const id = useFieldId();
  return (
    <div className={className}>
      <label htmlFor={id} className="label">{label}</label>
      {children(id)}
      {hint && <p className="mt-1 text-xs text-subtle">{hint}</p>}
    </div>
  );
}

export function Input({ label, hint, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode }) {
  return <Field label={label} hint={hint} className={className}>{(id) => <input id={id} className="field" {...rest} />}</Field>;
}

export function Textarea({ label, hint, className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: ReactNode }) {
  return <Field label={label} hint={hint} className={className}>{(id) => <textarea id={id} rows={3} className="field" {...rest} />}</Field>;
}

export function Select({ label, hint, options, placeholder, className, ...rest }:
  SelectHTMLAttributes<HTMLSelectElement> & { label: string; hint?: ReactNode; placeholder?: string; options: { value: string; label: string }[] }) {
  return (
    <Field label={label} hint={hint} className={className}>
      {(id) => (
        <select id={id} className="field" {...rest}>
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      )}
    </Field>
  );
}

export function Checkbox({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm">
      <input type="checkbox" className="h-4 w-4 accent-primary" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/* ---------- Badge ---------- */
const tone: Record<string, string> = {
  approved: "bg-green-50 text-green-700", paid: "bg-green-50 text-green-700", present: "bg-green-50 text-green-700",
  done: "bg-green-50 text-green-700", active: "bg-green-50 text-green-700", closed: "bg-slate-100 text-slate-700",
  issued: "bg-surface text-primary", completed: "bg-green-50 text-green-700", acknowledged: "bg-green-50 text-green-700",
  pending: "bg-amber-50 text-amber-700", draft: "bg-slate-100 text-slate-700", half_day: "bg-amber-50 text-amber-700",
  self_assessed: "bg-blue-50 text-blue-700", manager_reviewed: "bg-blue-50 text-blue-700", hr_reviewed: "bg-blue-50 text-blue-700",
  on_notice: "bg-amber-50 text-amber-700", in_stock: "bg-slate-100 text-slate-700", returned: "bg-slate-100 text-slate-700",
  rejected: "bg-red-50 text-red-700", cancelled: "bg-slate-100 text-slate-500", absent: "bg-red-50 text-red-700",
  exited: "bg-slate-100 text-slate-600", absconding: "bg-red-50 text-red-700", damaged: "bg-red-50 text-red-700", lost: "bg-red-50 text-red-700",
  expired: "bg-red-50 text-red-700", "renew soon": "bg-amber-50 text-amber-700", na: "bg-slate-100 text-slate-600",
  on_leave: "bg-blue-50 text-blue-700", holiday: "bg-surface text-primary", weekly_off: "bg-slate-100 text-slate-600",
};
export function Badge({ value, label }: { value?: string | null; label?: ReactNode }) {
  if (!value) return <span className="text-subtle">—</span>;
  return (
    <span className={clsx("inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", tone[value.toLowerCase()] ?? "bg-surface text-accent")}>
      {label ?? titleCase(value)}
    </span>
  );
}

/* ---------- States ---------- */
export function Spinner({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-subtle" role="status">
      <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden /> {label}
    </div>
  );
}

export function Empty({ title = "Nothing here yet", hint }: { title?: string; hint?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-10 text-center text-subtle">
      <Inbox className="h-8 w-8 text-primary/50" aria-hidden />
      <p className="font-semibold text-muted">{title}</p>
      {hint && <p className="text-sm">{hint}</p>}
    </div>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <div role="alert" className="flex items-start gap-2 rounded-md bg-red-50 p-3 text-sm text-red-700">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {(error as Error).message ?? String(error)}
    </div>
  );
}

/* ---------- Modal ---------- */
export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-accent/40 p-4 backdrop-blur-sm md:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title}
        className={clsx("w-full rounded-lg bg-white p-6 shadow-card", wide ? "max-w-4xl" : "max-w-lg")}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-accent">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="flex h-11 w-11 items-center justify-center rounded-md hover:bg-surface"><X className="h-5 w-5" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ---------- Toasts ---------- */
type Toast = { id: number; kind: "ok" | "err"; text: string };
const ToastCtx = createContext<(kind: Toast["kind"], text: string) => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((kind: Toast["kind"], text: string) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, kind, text }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), kind === "err" ? 7000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(92vw,380px)] flex-col gap-2" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={clsx("pointer-events-auto flex items-start gap-2 rounded-md p-3 text-sm shadow-card",
            t.kind === "ok" ? "bg-accent text-white" : "bg-red-600 text-white")}>
            {t.kind === "ok" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export function useToast() {
  const push = useContext(ToastCtx);
  return {
    ok: (t: string) => push("ok", t),
    err: (e: unknown) => push("err", (e as Error)?.message ?? String(e)),
  };
}

/* ---------- Table ---------- */
export interface Column<T> { key: string; header: ReactNode; cell: (row: T) => ReactNode; className?: string }
export function DataTable<T>({ rows, columns, loading, empty, rowKey, onRowClick }:
  { rows?: T[] | null; columns: Column<T>[]; loading?: boolean; empty?: ReactNode; rowKey: (r: T) => string; onRowClick?: (r: T) => void }) {
  if (loading) return <Spinner />;
  if (!rows?.length) return <div className="table-wrap">{empty ?? <Empty />}</div>;
  return (
    <div className="table-wrap">
      <table className="tbl">
        <thead><tr>{columns.map((c) => <th key={c.key} className={c.className}>{c.header}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={rowKey(r)} onClick={onRowClick ? () => onRowClick(r) : undefined} className={onRowClick ? "cursor-pointer" : undefined}>
              {columns.map((c) => <td key={c.key} className={c.className}>{c.cell(r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Avatar({ name, url, size = 36 }: { name?: string | null; url?: string | null; size?: number }) {
  const initials = (name ?? "?").split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  if (url) return <img src={url} alt="" width={size} height={size} className="rounded-full object-cover" style={{ width: size, height: size }} />;
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-full bg-surface font-bold text-primary" style={{ width: size, height: size, fontSize: size * 0.38 }} aria-hidden>
      {initials}
    </span>
  );
}
