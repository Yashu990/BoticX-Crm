# BoticX Labs Office CRM: Frontend

React 19 + Vite + TypeScript + Tailwind v4. It talks to Supabase directly; there is no Node server. The design tokens come from `../degine.md`: purple `#730394`, surface `#f9f0ff`, accent `#481a54`, 44px touch targets, 2px focus rings and reduced-motion support.

## Run locally

```bash
cd frontend
npm install
cp .env.example .env    # URL + publishable key only (already filled for this project)
npm run dev             # http://localhost:5173
```

## Deploy to Hostinger (Premium, static)

```bash
npm run build           # creates dist/ (includes .htaccess for SPA routing)
```

1. hPanel → **File Manager** → `public_html` (or the subdomain folder, e.g. `crm.yourdomain.com`).
2. Upload **everything inside `dist/`**, including the hidden `.htaccess`.
3. hPanel → **Security → SSL**: make sure HTTPS is on.
4. In Supabase → Authentication → URL Configuration, set the Site URL to this domain and add `https://<domain>/set-password` to Redirect URLs.

Re-deploy by building again and replacing the files. `index.html` is never cached; the hashed assets are cached for a year.

## Screens

| Who | Screens |
|---|---|
| Everyone | Dashboard, Attendance (check-in/out, WFH, corrections), Leave (apply, cancel, comp off, holiday calendar), Payslips (view + PDF), Reimbursements, KRA & Appraisal, Policies (read + acknowledge), My profile (contacts, documents, joining checklist) |
| Managers | Approvals (leave, comp off, attendance, claims), team attendance, team KRAs |
| HR / Accounts / Director | Employees (add, invite, confirm, roles, salary, balances, documents, checklists, letters), Payroll (run, adjustments, approve, PDFs + email, paid), Exit & FnF, Assets, Insurance, Letters, Announcements, Compliance, HR dashboard, Settings |

Menu items and routes are hidden by role. The real enforcement is RLS and the RPC checks in Supabase.

## Security notes

- Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are bundled. Never add the secret/service-role key, the DB password or the SMTP password here.
- Private files (documents, payslips, receipts) are opened through 2-minute signed URLs.
