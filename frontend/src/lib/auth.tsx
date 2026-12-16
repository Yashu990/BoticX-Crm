import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "./supabase";

export type Role = "super_admin" | "hr" | "manager" | "accounts" | "employee";

export interface Me {
  id: string;
  emp_code: string;
  full_name: string;
  first_name: string;
  email: string;
  region_id: string;
  department_id: string | null;
  designation_id: string | null;
  reporting_manager_id: string | null;
  employment_type: string;
  gender: string | null;
  status: string;
  avatar_url: string | null;
  regions?: { code: string; name: string; currency: string; timezone: string } | null;
  designations?: { title: string } | null;
}

interface AuthState {
  session: Session | null;
  loading: boolean;
  roles: Role[];
  me: Me | null;
  is: (...r: Role[]) => boolean;
  isHr: boolean;
  isPayroll: boolean;
  isManager: boolean;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const qc = useQueryClient();

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s);
      if (!s) qc.clear();
    });
    return () => sub.subscription.unsubscribe();
  }, [qc]);

  const uid = session?.user.id;
  const profile = useQuery({
    queryKey: ["me", uid],
    enabled: !!uid,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const [rolesRes, empRes] = await Promise.all([
        supabase.rpc("my_roles"),
        supabase.from("employees")
          .select("id, emp_code, full_name, first_name, email, region_id, department_id, designation_id, reporting_manager_id, employment_type, gender, status, avatar_url, regions(code,name,currency,timezone), designations(title)")
          .eq("user_id", uid!).maybeSingle(),
      ]);
      if (rolesRes.error) throw new Error(rolesRes.error.message);
      if (empRes.error) throw new Error(empRes.error.message);
      return { roles: (rolesRes.data ?? []) as Role[], me: empRes.data as unknown as Me | null };
    },
  });

  const roles = profile.data?.roles ?? [];
  const is = (...r: Role[]) => roles.some((x) => r.includes(x));
  const value: AuthState = {
    session,
    loading: !ready || (!!uid && profile.isLoading),
    roles,
    me: profile.data?.me ?? null,
    is,
    isHr: is("super_admin", "hr"),
    isPayroll: is("super_admin", "hr", "accounts"),
    isManager: is("super_admin", "hr", "manager"),
    signOut: async () => { await supabase.auth.signOut(); },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}
