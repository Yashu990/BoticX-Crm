import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { supabase, unwrap } from "./supabase";
import { useToast } from "../components/ui";

export interface EmployeeLite {
  id: string; emp_code: string; full_name: string; email: string; status: string;
  region_id: string; department_id: string | null; designation_id: string | null;
  reporting_manager_id: string | null; user_id: string | null;
}

export function useEmployees(includeExited = false) {
  return useQuery({
    queryKey: ["employees-lite", includeExited],
    queryFn: async () => {
      let q = supabase.from("employees")
        .select("id, emp_code, full_name, email, status, region_id, department_id, designation_id, reporting_manager_id, user_id")
        .order("emp_code");
      if (!includeExited) q = q.in("status", ["active", "on_notice"]);
      return unwrap(await q) as EmployeeLite[];
    },
  });
}

export function useLookup<T = Record<string, unknown>>(table: string, select = "*", order = "name") {
  return useQuery({
    queryKey: ["lookup", table, select, order],
    staleTime: 10 * 60_000,
    queryFn: async () => unwrap(await supabase.from(table).select(select).order(order)) as T[],
  });
}

export interface Region { id: string; code: string; name: string; currency: string; timezone: string; is_default: boolean }
export const useRegions = () => useLookup<Region>("regions", "*", "code");
export const useDepartments = () => useLookup<{ id: string; name: string }>("departments", "id, name");
export const useDesignations = () => useLookup<{ id: string; title: string; department_id: string | null }>("designations", "id, title, department_id", "title");
export interface LeaveType { id: string; code: string; name: string; allow_half_day: boolean; is_paid: boolean; certificate_after_days: number | null; is_active: boolean; sort_order: number }
export const useLeaveTypes = () => useLookup<LeaveType>("leave_types", "*", "sort_order");

export function useSettings() {
  return useQuery({
    queryKey: ["company_settings"],
    staleTime: 10 * 60_000,
    queryFn: async () => unwrap(await supabase.from("company_settings").select("*").eq("id", 1).single()) as Record<string, unknown>,
  });
}

/** Mutation wrapper: toast on success/error and invalidate the given query keys. */
export function useAction<A, R = unknown>(fn: (a: A) => Promise<R>, opts: { success?: string | ((r: R) => string); invalidate?: unknown[][]; onDone?: (r: R) => void } = {}) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      opts.invalidate?.forEach((k) => qc.invalidateQueries({ queryKey: k }));
      if (opts.success) toast.ok(typeof opts.success === "function" ? opts.success(r) : opts.success);
      opts.onDone?.(r);
    },
    onError: (e) => toast.err(e),
  });
}

export const empName = (list: EmployeeLite[] | undefined, id?: string | null) =>
  list?.find((e) => e.id === id)?.full_name ?? "—";

/** Tab state kept in the URL (?tab=...), so sidebar sub-items can open a tab directly. */
export function useTabParam<T extends string>(fallback: T, name = "tab"): [T, (v: T) => void] {
  const [sp, setSp] = useSearchParams();
  const v = (sp.get(name) as T | null) ?? fallback;
  return [v, (next: T) => { const n = new URLSearchParams(sp); n.set(name, next); setSp(n, { replace: true }); }];
}
