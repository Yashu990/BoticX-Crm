# BoticX-Crm

BoticX Labs Office CRM covers HR, attendance, leave, payroll and payslips, reimbursements, KRA appraisals, exit/FnF, assets, insurance, letters, policies and compliance.

| Folder | What |
|---|---|
| [`backend/`](backend/README.md) | Supabase: Postgres schema, business rules as RPCs, RLS, storage, Edge Functions, seed data, tests |
| [`frontend/`](frontend/README.md) | React + Vite + Tailwind app, built to `dist/` and hosted on Hostinger |
| `degine.md` | Design tokens used by the frontend |

Secrets (DB password, service-role key, SMTP password) are never committed. Set them with `supabase secrets set` or in the Supabase dashboard.
