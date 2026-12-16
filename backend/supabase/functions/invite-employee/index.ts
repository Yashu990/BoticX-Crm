// POST /functions/v1/invite-employee        (HR / super admin only)
//
// Body:
//   { "employee_ids": ["uuid", ...] }                       -> sends invite emails (user sets own password)
//   { "employee_ids": [...], "temporary_password": "..." }  -> creates logins directly, no email needed
//   optional "redirect_to": URL of the React app's set-password page (defaults to SITE_URL secret)
//
// The database trigger on auth.users links each new login to the employee row
// with the same email and grants the 'employee' role.

import { adminClient, requireRole } from "../_shared/auth.ts";
import { corsHeaders, handleError, HttpError, json, readJson } from "../_shared/http.ts";

interface Body {
  employee_id?: string;
  employee_ids?: string[];
  temporary_password?: string;
  redirect_to?: string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    if (req.method !== "POST") throw new HttpError(405, "Method not allowed");
    await requireRole(req, ["super_admin", "hr"]);

    const body = await readJson<Body>(req);
    const ids = body.employee_ids ?? (body.employee_id ? [body.employee_id] : []);
    if (!ids.length) throw new HttpError(400, "employee_id or employee_ids is required");
    if (ids.length > 100) throw new HttpError(400, "At most 100 employees per request");
    if (body.temporary_password !== undefined && body.temporary_password.length < 8) {
      throw new HttpError(400, "temporary_password must be at least 8 characters");
    }
    const redirectTo = body.redirect_to ?? Deno.env.get("SITE_URL") ?? undefined;

    const admin = adminClient();
    const { data: employees, error } = await admin
      .from("employees")
      .select("id, email, full_name, user_id, status")
      .in("id", ids);
    if (error) throw new HttpError(500, error.message);

    const results = [];
    for (const id of ids) {
      const emp = employees?.find((e) => e.id === id);
      if (!emp) {
        results.push({ employee_id: id, ok: false, error: "Employee not found" });
        continue;
      }
      if (emp.user_id) {
        results.push({ employee_id: id, email: emp.email, ok: false, error: "Employee already has a login" });
        continue;
      }
      if (!["active", "on_notice"].includes(emp.status)) {
        results.push({ employee_id: id, email: emp.email, ok: false, error: `Employee is ${emp.status}` });
        continue;
      }

      const metadata = { employee_id: emp.id, full_name: emp.full_name };
      const { error: authError } = body.temporary_password
        ? await admin.auth.admin.createUser({
          email: emp.email,
          password: body.temporary_password,
          email_confirm: true,
          user_metadata: metadata,
        })
        : await admin.auth.admin.inviteUserByEmail(emp.email, { redirectTo, data: metadata });

      results.push(
        authError
          ? { employee_id: id, email: emp.email, ok: false, error: authError.message }
          : { employee_id: id, email: emp.email, ok: true, method: body.temporary_password ? "password" : "invite" },
      );
    }

    return json({ results });
  } catch (err) {
    return handleError(err);
  }
});
