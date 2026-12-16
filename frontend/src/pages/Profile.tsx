import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { rpc, supabase, unwrap } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useAction, useDepartments } from "../lib/data";
import { fmtDate, titleCase } from "../lib/format";
import { Avatar, Button, Card, Empty, Input, PageHeader, Spinner } from "../components/ui";
import { MyDisciplinary } from "./Disciplinary";
import { ChecklistPanel, DocumentsPanel } from "../components/EmployeePanels";

const EDITABLE = [
  ["phone", "Mobile"], ["personal_email", "Personal email"], ["blood_group", "Blood group"],
  ["current_address", "Current address"], ["permanent_address", "Permanent address"],
  ["emergency_contact_name", "Emergency contact name"], ["emergency_contact_relation", "Relation"], ["emergency_contact_phone", "Emergency phone"],
  ["nominee_name", "Nominee name"], ["nominee_relation", "Nominee relation"],
] as const;

export default function Profile() {
  const { me } = useAuth();
  const depts = useDepartments();
  const q = useQuery({
    queryKey: ["profile", me?.id], enabled: !!me,
    queryFn: async () => {
      const [e, s] = await Promise.all([
        supabase.from("employees").select("*, regions(name), designations(title)").eq("id", me!.id).single(),
        supabase.from("employee_sensitive").select("*").eq("employee_id", me!.id).maybeSingle(),
      ]);
      return { emp: unwrap(e) as any, sens: (unwrap(s) ?? {}) as Record<string, string | null> };
    },
  });
  const [f, setF] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!q.data) return;
    const v: Record<string, string> = {};
    for (const [k] of EDITABLE) v[k] = String((k === "phone" ? q.data.emp.phone : q.data.sens[k]) ?? "");
    setF(v);
  }, [q.data]);

  const save = useAction(() => rpc("update_my_profile", Object.fromEntries(EDITABLE.map(([k]) => [`_${k}`, f[k] || null]))),
    { success: "Profile updated", invalidate: [["profile"]] });

  if (!me) return <Empty title="No employee profile linked" />;
  if (q.isLoading || !q.data) return <Spinner />;
  const e = q.data.emp;
  const s = q.data.sens;
  const facts: [string, string][] = [
    ["Employee code", e.emp_code], ["Official email", e.email], ["Designation", e.designations?.title ?? "—"],
    ["Department", depts.data?.find((d) => d.id === e.department_id)?.name ?? "—"], ["Region", e.regions?.name ?? "—"],
    ["Employment type", titleCase(e.employment_type)], ["Date of joining", fmtDate(e.date_of_joining)],
    ["Probation ends", fmtDate(e.probation_end_date)], ["Confirmed on", fmtDate(e.confirmation_date)],
    ["Date of birth", fmtDate(e.date_of_birth)], ["PAN", s.pan_number ? `••••••${String(s.pan_number).slice(-4)}` : "—"],
    ["Bank account", s.bank_account_number ? `••••${String(s.bank_account_number).slice(-4)} · ${s.bank_name ?? ""}` : "—"],
  ];

  return (
    <div>
      <PageHeader title="My profile" subtitle="Official details are managed by HR. Keep your contact details up to date." />
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <div className="mb-4 flex items-center gap-3"><Avatar name={e.full_name} url={e.avatar_url} size={56} /><div><div className="text-lg font-bold">{e.full_name}</div><div className="text-sm text-subtle">{e.designations?.title}</div></div></div>
          <dl className="space-y-2 text-sm">{facts.map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-subtle">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}</dl>
        </Card>
        <Card title="Contact & emergency details" className="lg:col-span-2">
          <form className="grid gap-4 md:grid-cols-2" onSubmit={(ev) => { ev.preventDefault(); save.mutate(undefined); }}>
            {EDITABLE.map(([k, label]) => <Input key={k} label={label} value={f[k] ?? ""} onChange={(ev) => setF({ ...f, [k]: ev.target.value })} className={k.includes("address") ? "md:col-span-2" : undefined} />)}
            <div className="flex justify-end md:col-span-2"><Button type="submit" loading={save.isPending}>Save changes</Button></div>
          </form>
        </Card>
        <div className="lg:col-span-2"><DocumentsPanel employeeId={me.id} /></div>
        <ChecklistPanel employeeId={me.id} kind="joining" />
        <div className="lg:col-span-2"><MyDisciplinary /></div>
      </div>
    </div>
  );
}
