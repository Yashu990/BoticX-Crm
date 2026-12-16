// POST /functions/v1/generate-payslips      (super admin / HR / accounts only)
//
// Body:
//   {
//     "payroll_run_id": "uuid",          // run must be approved or paid
//     "employee_ids":   ["uuid", ...],   // optional: only these employees
//     "send_email":     true             // optional: email the PDF to each employee (needs SMTP_* + EMAIL_FROM secrets)
//   }
//
// Creates one PDF per payslip at  payslips/<employee_id>/<YYYY>-<MM>.pdf  and stores the path on the payslip.

import { adminClient, requireRole } from "../_shared/auth.ts";
import { createMailer, emailConfigured } from "../_shared/email.ts";
import { corsHeaders, handleError, HttpError, json, readJson } from "../_shared/http.ts";
import { formatINR } from "../_shared/money.ts";
import { buildPayslipPdf, MONTHS, type PayslipRow } from "../_shared/payslip-pdf.ts";

interface Body {
  payroll_run_id?: string;
  employee_ids?: string[];
  send_email?: boolean;
}

async function loadLogo(url: string | null | undefined): Promise<Uint8Array | null> {
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    if (req.method !== "POST") throw new HttpError(405, "Method not allowed");
    await requireRole(req, ["super_admin", "hr", "accounts"]);

    const body = await readJson<Body>(req);
    if (!body.payroll_run_id) throw new HttpError(400, "payroll_run_id is required");
    if (body.send_email && !emailConfigured()) {
      throw new HttpError(400, "Email is not configured: set SMTP_HOST, SMTP_USER, SMTP_PASS and EMAIL_FROM secrets");
    }

    const admin = adminClient();

    const { data: run, error: runError } = await admin
      .from("payroll_runs").select("*").eq("id", body.payroll_run_id).maybeSingle();
    if (runError) throw new HttpError(500, runError.message);
    if (!run) throw new HttpError(404, "Payroll run not found");
    if (run.status === "draft") throw new HttpError(409, "Approve the payroll run before generating payslip PDFs");

    const { data: company, error: companyError } = await admin
      .from("company_settings").select("*").eq("id", 1).single();
    if (companyError) throw new HttpError(500, companyError.message);

    let query = admin.from("payslips").select("*").eq("payroll_run_id", run.id);
    if (body.employee_ids?.length) query = query.in("employee_id", body.employee_ids);
    const { data: slips, error: slipError } = await query;
    if (slipError) throw new HttpError(500, slipError.message);

    const logo = await loadLogo(company.logo_url);
    const period = `${MONTHS[run.month - 1]} ${run.year}`;
    const results = [];
    const mailer = body.send_email ? createMailer() : null;

    try {
      for (const slip of slips ?? []) {
        try {
          const pdf = await buildPayslipPdf(slip as PayslipRow, company, logo);
          const path = `${slip.employee_id}/${slip.year}-${String(slip.month).padStart(2, "0")}.pdf`;

          const { error: uploadError } = await admin.storage
            .from("payslips")
            .upload(path, pdf, { contentType: "application/pdf", upsert: true });
          if (uploadError) throw uploadError;

          const update: Record<string, unknown> = { pdf_path: path };
          let emailed = false;
          const to = slip.employee_snapshot?.email as string | undefined;
          if (mailer && to) {
            const name = escapeHtml(String(slip.employee_snapshot?.name ?? ""));
            await mailer.send({
              to,
              subject: `Payslip for ${period} - ${company.company_name}`,
              html: `<p>Hi ${name},</p>
                     <p>Please find attached your payslip for <b>${period}</b>.</p>
                     <p>Net pay: <b>${slip.currency ?? "INR"} ${formatINR(Number(slip.net_pay))}</b></p>
                     <p>Regards,<br/>${escapeHtml(company.company_name)} HR</p>`,
              attachments: [{ filename: `Payslip-${period.replace(" ", "-")}.pdf`, content: pdf, contentType: "application/pdf" }],
            });
            update.emailed_at = new Date().toISOString();
            emailed = true;
          }

          const { error: updateError } = await admin.from("payslips").update(update).eq("id", slip.id);
          if (updateError) throw updateError;

          results.push({ employee_id: slip.employee_id, ok: true, pdf_path: path, emailed });
        } catch (err) {
          results.push({
            employee_id: slip.employee_id,
            ok: false,
            error: err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err),
          });
        }
      }
    } finally {
      await mailer?.close().catch(() => {});
    }

    return json({
      payroll_run_id: run.id,
      total: results.length,
      succeeded: results.filter((r) => r.ok).length,
      results,
    });
  } catch (err) {
    return handleError(err);
  }
});
