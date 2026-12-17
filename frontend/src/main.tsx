import { lazy, StrictMode, Suspense, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "./index.css";
import { AuthProvider, useAuth, type Role } from "./lib/auth";
import { Spinner, ToastProvider } from "./components/ui";
import { Layout } from "./components/Layout";
import { Login, SetPassword } from "./pages/Login";

const Dashboard = lazy(() => import("./pages/Dashboard"));
const Attendance = lazy(() => import("./pages/Attendance"));
const Leave = lazy(() => import("./pages/Leave"));
const Payslips = lazy(() => import("./pages/Payslips"));
const Expenses = lazy(() => import("./pages/Expenses"));
const Kra = lazy(() => import("./pages/Kra"));
const Policies = lazy(() => import("./pages/Policies"));
const Profile = lazy(() => import("./pages/Profile"));
const Approvals = lazy(() => import("./pages/Approvals"));
const Employees = lazy(() => import("./pages/Employees"));
const EmployeeDetail = lazy(() => import("./pages/EmployeeDetail"));
const Payroll = lazy(() => import("./pages/Payroll"));
const Exits = lazy(() => import("./pages/Exits"));
const Assets = lazy(() => import("./pages/Assets"));
const Insurance = lazy(() => import("./pages/Insurance"));
const Letters = lazy(() => import("./pages/Letters"));
const Announcements = lazy(() => import("./pages/Announcements"));
const Compliance = lazy(() => import("./pages/Compliance"));
const Reports = lazy(() => import("./pages/Reports"));
const SettingsPage = lazy(() => import("./pages/Settings"));
const Compensation = lazy(() => import("./pages/Compensation"));
const AuditLog = lazy(() => import("./pages/AuditLog"));
const Onboarding = lazy(() => import("./pages/Onboarding"));
const Documents = lazy(() => import("./pages/Documents"));
const Disciplinary = lazy(() => import("./pages/Disciplinary"));
const PayrollInputs = lazy(() => import("./pages/PayrollInputs"));
const EmployeeWizard = lazy(() => import("./pages/EmployeeWizard"));
const BulkImport = lazy(() => import("./pages/BulkImport"));
const Recruitment = lazy(() => import("./pages/Recruitment"));

const qc = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 30_000 } },
});

function Protected({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  if (loading) return <div className="flex min-h-full items-center justify-center"><Spinner /></div>;
  if (!session) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function RoleGate({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { is } = useAuth();
  if (!is(...roles)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

const HR: Role[] = ["super_admin", "hr"];
const PAY: Role[] = ["super_admin", "hr", "accounts"];
const APPROVERS: Role[] = ["super_admin", "hr", "manager", "accounts"];

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <Suspense fallback={<Spinner />}>
              <Routes>
                <Route path="/login" element={<Login />} />
                <Route path="/set-password" element={<SetPassword />} />
                <Route element={<Protected><Layout /></Protected>}>
                  <Route index element={<Dashboard />} />
                  <Route path="attendance" element={<Attendance />} />
                  <Route path="leave" element={<Leave />} />
                  <Route path="payslips" element={<Payslips />} />
                  <Route path="expenses" element={<Expenses />} />
                  <Route path="kra" element={<Kra />} />
                  <Route path="policies" element={<Policies />} />
                  <Route path="profile" element={<Profile />} />
                  <Route path="approvals" element={<RoleGate roles={APPROVERS}><Approvals /></RoleGate>} />
                  <Route path="employees" element={<RoleGate roles={PAY}><Employees /></RoleGate>} />
                  <Route path="employees/new" element={<RoleGate roles={HR}><EmployeeWizard /></RoleGate>} />
                  <Route path="employees/import" element={<RoleGate roles={HR}><BulkImport /></RoleGate>} />
                  <Route path="employees/:id/edit" element={<RoleGate roles={HR}><EmployeeWizard /></RoleGate>} />
                  <Route path="recruitment" element={<RoleGate roles={HR}><Recruitment /></RoleGate>} />
                  <Route path="employees/:id" element={<RoleGate roles={APPROVERS}><EmployeeDetail /></RoleGate>} />
                  <Route path="payroll" element={<RoleGate roles={PAY}><Payroll /></RoleGate>} />
                  <Route path="exits" element={<RoleGate roles={PAY}><Exits /></RoleGate>} />
                  <Route path="assets" element={<RoleGate roles={HR}><Assets /></RoleGate>} />
                  <Route path="insurance" element={<RoleGate roles={PAY}><Insurance /></RoleGate>} />
                  <Route path="letters" element={<RoleGate roles={HR}><Letters /></RoleGate>} />
                  <Route path="announcements" element={<RoleGate roles={HR}><Announcements /></RoleGate>} />
                  <Route path="compliance" element={<RoleGate roles={PAY}><Compliance /></RoleGate>} />
                  <Route path="reports" element={<RoleGate roles={PAY}><Reports /></RoleGate>} />
                  <Route path="settings" element={<RoleGate roles={PAY}><SettingsPage /></RoleGate>} />
                  <Route path="compensation" element={<RoleGate roles={APPROVERS}><Compensation /></RoleGate>} />
                  <Route path="onboarding" element={<RoleGate roles={HR}><Onboarding /></RoleGate>} />
                  <Route path="documents" element={<RoleGate roles={HR}><Documents /></RoleGate>} />
                  <Route path="disciplinary" element={<RoleGate roles={HR}><Disciplinary /></RoleGate>} />
                  <Route path="payroll-inputs" element={<RoleGate roles={PAY}><PayrollInputs /></RoleGate>} />
                  <Route path="audit" element={<RoleGate roles={HR}><AuditLog /></RoleGate>} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
              </Routes>
            </Suspense>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
