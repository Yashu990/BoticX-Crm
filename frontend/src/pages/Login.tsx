import { useState } from "react";
import { Navigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { Button, ErrorNote, Input } from "../components/ui";

function Shell({ children, title, subtitle }: { children: React.ReactNode; title: string; subtitle: string }) {
  return (
    <div className="grid min-h-full lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-accent p-12 text-white lg:flex">
        <div className="flex items-center gap-3">
          <img src="/favicon.svg" alt="" width={40} height={40} />
          <span className="text-xl font-bold">BoticX Labs</span>
        </div>
        <div>
          <h1 className="text-[50px] font-bold leading-[1.1] tracking-[-0.6px]">Your office,<br />in one place.</h1>
          <p className="mt-4 max-w-md text-white/75">Attendance, leave, payslips, reimbursements, appraisals and policies for everyone at BoticX Labs.</p>
        </div>
        <p className="text-xs text-white/50">© {new Date().getFullYear()} BoticX Labs LLP</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2 lg:hidden">
            <img src="/favicon.svg" alt="" width={32} height={32} /><span className="text-lg font-bold text-accent">BoticX Labs</span>
          </div>
          <h2 className="text-2xl font-bold">{title}</h2>
          <p className="mb-6 mt-1 text-subtle">{subtitle}</p>
          {children}
        </div>
      </div>
    </div>
  );
}

export function Login() {
  const { session } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [mode, setMode] = useState<"login" | "forgot">("login");
  const [sent, setSent] = useState(false);

  if (session) return <Navigate to="/" replace />;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    if (mode === "login") {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) setErr(new Error(error.message === "Invalid login credentials" ? "Wrong email or password." : error.message));
    } else {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${location.origin}/set-password` });
      if (error) setErr(error); else setSent(true);
    }
    setBusy(false);
  }

  return (
    <Shell title={mode === "login" ? "Sign in" : "Reset password"} subtitle={mode === "login" ? "Use your official BoticX email." : "We'll email you a link to set a new password."}>
      <form onSubmit={submit} className="space-y-4">
        <Input label="Work email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        {mode === "login" && <Input label="Password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}
        <ErrorNote error={err} />
        {sent && <p className="rounded-md bg-green-50 p-3 text-sm text-green-700">If that email has an account, a reset link is on its way.</p>}
        <Button type="submit" className="w-full" loading={busy}>{mode === "login" ? "Sign in" : "Send reset link"}</Button>
        <button type="button" className="min-h-11 w-full text-sm font-semibold text-primary hover:underline" onClick={() => { setMode(mode === "login" ? "forgot" : "login"); setErr(null); setSent(false); }}>
          {mode === "login" ? "Forgot password?" : "Back to sign in"}
        </button>
      </form>
    </Shell>
  );
}

/** Landing page for invite and password-reset links. */
export function SetPassword() {
  const { session, loading } = useAuth();
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [done, setDone] = useState(false);

  if (done) return <Navigate to="/" replace />;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pw.length < 8) return setErr(new Error("Use at least 8 characters."));
    if (pw !== pw2) return setErr(new Error("The passwords don't match."));
    setBusy(true); setErr(null);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) setErr(error); else setDone(true);
  }

  return (
    <Shell title="Set your password" subtitle="Choose a password for your BoticX Office account.">
      {!loading && !session ? (
        <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">This link has expired or was already used. Ask HR for a new invite, or use "Forgot password" on the sign-in page.</p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Input label="New password" type="password" autoComplete="new-password" required value={pw} onChange={(e) => setPw(e.target.value)} hint="At least 8 characters." />
          <Input label="Confirm password" type="password" autoComplete="new-password" required value={pw2} onChange={(e) => setPw2(e.target.value)} />
          <ErrorNote error={err} />
          <Button type="submit" className="w-full" loading={busy}>Save password</Button>
        </form>
      )}
    </Shell>
  );
}
