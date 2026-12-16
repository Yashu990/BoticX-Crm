import { format, parseISO } from "date-fns";

export function fmtDate(d?: string | null, pattern = "dd MMM yyyy") {
  if (!d) return "—";
  try { return format(parseISO(d), pattern); } catch { return d; }
}

export function fmtDateTime(d?: string | null) {
  return fmtDate(d, "dd MMM yyyy, hh:mm a");
}

export function fmtTime(d?: string | null) {
  return fmtDate(d, "hh:mm a");
}

export function fmtMoney(n?: number | string | null, currency = "INR") {
  if (n === null || n === undefined || n === "") return "—";
  const v = Number(n);
  const locale = currency === "INR" ? "en-IN" : "en-NP";
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 2 }).format(v);
  } catch {
    return `${currency} ${v.toLocaleString("en-IN")}`;
  }
}

export function fmtNum(n?: number | string | null) {
  if (n === null || n === undefined || n === "") return "—";
  return Number(n).toLocaleString("en-IN");
}

export function minutesToHours(m?: number | null) {
  if (!m && m !== 0) return "—";
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

export function titleCase(s?: string | null) {
  if (!s) return "—";
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
