import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import clsx from "clsx";
import {
  LayoutDashboard, Clock, CalendarDays, Wallet, Receipt, Target, FileText, UserRound, CheckSquare,
  Users, Banknote, LogOut as ExitIcon, Laptop, ShieldCheck, Mail, ClipboardList, BarChart3, Settings, Menu, X, LogOut, Megaphone, HandCoins, History,
  UserPlus, FolderOpen, Gavel,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { rpc } from "../lib/supabase";
import { useAuth, type Role } from "../lib/auth";
import { Avatar } from "./ui";

interface Item { to: string; label: string; icon: typeof Clock; roles?: Role[] }
const groups: { title: string; items: Item[] }[] = [
  { title: "", items: [{ to: "/", label: "Dashboard", icon: LayoutDashboard }] },
  { title: "My work", items: [
    { to: "/attendance", label: "Attendance", icon: Clock },
    { to: "/leave", label: "Leave", icon: CalendarDays },
    { to: "/payslips", label: "Payslips", icon: Wallet },
    { to: "/expenses", label: "Reimbursements", icon: Receipt },
    { to: "/kra", label: "KRA & Appraisal", icon: Target },
    { to: "/policies", label: "Policies", icon: FileText },
    { to: "/profile", label: "My profile", icon: UserRound },
  ] },
  { title: "Team", items: [
    { to: "/approvals", label: "Approvals", icon: CheckSquare, roles: ["super_admin", "hr", "manager", "accounts"] },
    { to: "/compensation", label: "Salary & bonus", icon: HandCoins, roles: ["super_admin", "hr", "manager", "accounts"] },
  ] },
  { title: "HR & Admin", items: [
    { to: "/employees", label: "Employees", icon: Users, roles: ["super_admin", "hr", "accounts"] },
    { to: "/payroll", label: "Payroll", icon: Banknote, roles: ["super_admin", "hr", "accounts"] },
    { to: "/exits", label: "Exit & FnF", icon: ExitIcon, roles: ["super_admin", "hr", "accounts"] },
    { to: "/assets", label: "Assets", icon: Laptop, roles: ["super_admin", "hr"] },
    { to: "/insurance", label: "Insurance", icon: ShieldCheck, roles: ["super_admin", "hr", "accounts"] },
    { to: "/letters", label: "Letters", icon: Mail, roles: ["super_admin", "hr"] },
    { to: "/announcements", label: "Announcements", icon: Megaphone, roles: ["super_admin", "hr"] },
    { to: "/compliance", label: "Compliance", icon: ClipboardList, roles: ["super_admin", "hr", "accounts"] },
    { to: "/reports", label: "Reports", icon: BarChart3, roles: ["super_admin", "hr", "accounts"] },
    { to: "/settings", label: "Settings", icon: Settings, roles: ["super_admin", "hr", "accounts"] },
    { to: "/audit", label: "Audit log", icon: History, roles: ["super_admin"] },
  ] },
];

// The Director sees the company, not a personal workspace: no attendance, leave, payslips or claims of their own.
const directorGroups: { title: string; items: Item[] }[] = [
  { title: "", items: [{ to: "/", label: "Company overview", icon: LayoutDashboard }] },
  { title: "Decisions", items: [
    { to: "/approvals", label: "Approvals", icon: CheckSquare },
    { to: "/compensation", label: "Salary & bonus", icon: HandCoins },
    { to: "/payroll", label: "Payroll", icon: Banknote },
    { to: "/kra", label: "Performance (KRA)", icon: Target },
    { to: "/policies", label: "Policies", icon: FileText },
  ] },
  { title: "Company", items: [
    { to: "/employees", label: "Employees", icon: Users },
    { to: "/reports", label: "Reports", icon: BarChart3 },
    { to: "/exits", label: "Exit & FnF", icon: ExitIcon },
    { to: "/assets", label: "Assets", icon: Laptop },
    { to: "/insurance", label: "Insurance", icon: ShieldCheck },
    { to: "/letters", label: "Letters", icon: Mail },
    { to: "/announcements", label: "Announcements", icon: Megaphone },
    { to: "/compliance", label: "Compliance", icon: ClipboardList },
  ] },
  { title: "System", items: [
    { to: "/settings", label: "Settings", icon: Settings },
    { to: "/audit", label: "Audit log", icon: History },
  ] },
];

// HR runs the people side of the company; they are also an employee, so a small "Me" group stays.
const hrGroups: { title: string; items: Item[] }[] = [
  { title: "", items: [{ to: "/", label: "Dashboard", icon: LayoutDashboard }] },
  { title: "People", items: [
    { to: "/employees", label: "Employees", icon: Users },
    { to: "/onboarding", label: "Onboarding", icon: UserPlus },
    { to: "/attendance", label: "Attendance", icon: Clock },
    { to: "/leave", label: "Leave management", icon: CalendarDays },
    { to: "/payroll-inputs", label: "Payroll inputs", icon: Banknote },
    { to: "/kra", label: "Appraisal & performance", icon: Target },
    { to: "/exits", label: "Exit management", icon: ExitIcon },
    { to: "/documents", label: "Documents", icon: FolderOpen },
    { to: "/disciplinary", label: "Disciplinary", icon: Gavel },
    { to: "/approvals", label: "Approvals", icon: CheckSquare },
  ] },
  { title: "Company", items: [
    { to: "/policies", label: "Policies", icon: FileText },
    { to: "/letters", label: "Letters", icon: Mail },
    { to: "/announcements", label: "Announcements", icon: Megaphone },
    { to: "/compensation", label: "Salary & bonus", icon: HandCoins },
    { to: "/payroll", label: "Payroll runs", icon: Wallet },
    { to: "/assets", label: "Assets", icon: Laptop },
    { to: "/insurance", label: "Insurance", icon: ShieldCheck },
    { to: "/compliance", label: "Compliance", icon: ClipboardList },
    { to: "/reports", label: "Reports", icon: BarChart3 },
    { to: "/settings", label: "Settings", icon: Settings },
  ] },
  { title: "Me", items: [
    { to: "/payslips", label: "My payslips", icon: Wallet },
    { to: "/expenses", label: "Reimbursements", icon: Receipt },
    { to: "/profile", label: "My profile", icon: UserRound },
  ] },
];

function Logo() {
  return (
    <div className="rounded-lg bg-white px-3 py-3">
      <img src="/logo-wordmark.png" alt="BoticX Labs" width={280} height={45} className="h-auto w-full max-w-[200px]" />
      <div className="mt-1 text-[11px] font-semibold uppercase tracking-widest text-accent/70">Office</div>
    </div>
  );
}

export function Layout() {
  const { me, is, roles, signOut, session } = useAuth();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  const approver = is("super_admin", "hr", "manager", "accounts");
  const summary = useQuery({ queryKey: ["dashboard_summary"], enabled: approver && !!me, queryFn: () => rpc<{ pending_approvals: Record<string, number> }>("dashboard_summary") });
  const waiting = Object.values(summary.data?.pending_approvals ?? {}).reduce((a, n) => a + (Number(n) || 0), 0);

  const nav = (
    <nav className="flex h-full flex-col gap-5 overflow-y-auto bg-accent px-3 py-5" aria-label="Main">
      <Logo />
      {(is("super_admin") ? directorGroups : is("hr") ? hrGroups : groups).map((g) => {
        const items = g.items.filter((i) => !i.roles || is(...i.roles));
        if (!items.length) return null;
        return (
          <div key={g.title || "main"}>
            {g.title && <div className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-widest text-white/50">{g.title}</div>}
            <ul className="space-y-0.5">
              {items.map(({ to, label, icon: Icon }) => (
                <li key={to}>
                  <NavLink to={to} end={to === "/"}
                    className={({ isActive }) => clsx("flex min-h-11 items-center gap-3 rounded-md px-3 text-sm font-medium transition-all duration-200 ease-brand",
                      isActive ? "bg-white text-primary" : "text-white/85 hover:bg-white/10 hover:text-white")}>
                    <Icon className="h-[18px] w-[18px]" aria-hidden /> <span className="flex-1">{label}</span>
                    {to === "/approvals" && waiting > 0 && <span className="rounded-full bg-red-500 px-2 py-0.5 text-xs font-bold text-white" aria-label={`${waiting} waiting`}>{waiting}</span>}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <div className="mt-auto rounded-lg bg-white/10 p-3 text-white">
        <div className="flex items-center gap-2">
          <Avatar name={me?.full_name ?? session?.user.email} url={me?.avatar_url} size={36} />
          <NavLink to="/profile" className="min-w-0 flex-1 rounded hover:underline" title="My profile">
            <div className="truncate text-sm font-semibold">{me?.full_name ?? session?.user.email}</div>
            <div className="truncate text-xs text-white/60">{me?.emp_code ?? ""} {roles.filter((r) => r !== "employee").map((r) => r.replace("_", " ")).join(", ")}</div>
          </NavLink>
          <button onClick={signOut} aria-label="Sign out" className="flex h-11 w-11 items-center justify-center rounded-md hover:bg-white/10"><LogOut className="h-4 w-4" /></button>
        </div>
      </div>
    </nav>
  );

  return (
    <div className="flex min-h-full">
      <aside className="fixed inset-y-0 left-0 hidden w-64 lg:block">{nav}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72">{nav}</aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line-strong bg-white/90 px-4 backdrop-blur lg:hidden">
          <button onClick={() => setOpen(!open)} aria-label="Menu" className="flex h-11 w-11 items-center justify-center rounded-md hover:bg-surface">
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          <img src="/logo-wordmark.png" alt="BoticX Labs" width={140} height={23} className="h-6 w-auto" />
        </header>
        <main className="flex-1 bg-surface/40 px-4 py-6 md:px-8 md:py-8">
          {!me && (
            <div className="mb-6 rounded-lg bg-amber-50 p-4 text-sm text-amber-800">
              Your login is not linked to an employee record yet. Ask HR to add you with this email ({session?.user.email}).
            </div>
          )}
          <Outlet />
        </main>
      </div>
    </div>
  );
}
