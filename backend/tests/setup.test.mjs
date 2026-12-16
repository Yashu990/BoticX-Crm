// Runs supabase/setup/01_database.sql and 02_super_admin.sql exactly as they
// would be pasted into the Supabase SQL Editor, then signs in as that admin.
// Run: npm run build:setup && npm run test:setup
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const db = new PGlite();
let pass = 0, fail = 0;
const ok = (c, m, x) => { if (c) { pass++; console.log("  ✔", m); } else { fail++; console.log("  ✘", m, x ?? ""); } };
const err = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };

await db.exec(read("./supabase-stubs.sql"));
const setup = read("../supabase/setup/01_database.sql");
const admin = read("../supabase/setup/02_super_admin.sql");

console.log("01_database.sql");
const e1 = await err(setup);
ok(!e1, "runs in one go on an empty database", e1);
const counts = (await db.query(`select
  (select count(*) from public.regions)::int regions, (select count(*) from public.leave_types)::int leave_types,
  (select count(*) from public.holidays)::int holidays, (select count(*) from public.policy_documents)::int policies,
  (select count(*) from public.letter_templates)::int letters, (select count(*) from storage.buckets)::int buckets`)).rows[0];
ok(counts.regions === 2 && counts.leave_types === 7 && counts.holidays > 20 && counts.policies === 7 && counts.letters === 5 && counts.buckets === 5, "seed data present", counts);
const e2 = await err(setup);
ok(e2 && /already installed/.test(e2), "second run is refused and changes nothing", e2);

console.log("02_super_admin.sql");
const e3 = await err(admin);
ok(e3 && /Edit v_email/.test(e3), "refuses to run with the placeholder email", e3);
const edited = admin.replace("'you@example.com';", "'Owner@BoticX.test';").replace("'Your';", "'Test';").replace("'Name';", "'Owner';");
const e4 = await err(edited);
ok(e4 && /No login found/.test(e4), "explains when the auth user doesn't exist yet", e4);

const uid = "00000000-0000-0000-0000-0000000000aa";
await db.query("insert into auth.users (id, email) values ($1, 'owner@boticx.test')", [uid]);
const e5 = await err(edited);
ok(!e5, "makes the login super admin", e5);
const e6 = await err(edited);
ok(!e6, "safe to run again", e6);
const who = (await db.query(`select e.emp_code, e.user_id, array_agg(r.role::text order by r.role) roles,
  (select count(*) from public.leave_balances b where b.employee_id = e.id)::int balances
  from public.employees e join public.user_roles r on r.user_id = e.user_id group by e.id`)).rows;
ok(who.length === 1 && who[0].user_id === uid && who[0].roles.includes("super_admin") && who[0].roles.includes("employee"), "one employee, linked, roles super_admin + employee", who);
ok(who[0]?.emp_code === "BTX-001" && who[0].balances > 0, "emp code BTX-001 and leave balances created", who[0]);

console.log("signed in as the admin");
process.on("uncaughtException", (e) => { console.log("  ✘", e.message); process.exit(1); });
await db.query("select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claim.role', 'authenticated', false)", [uid]);
await db.exec("set role authenticated");
const roles = (await db.query("select public.my_roles() r")).rows.map((x) => x.r);
ok(roles.includes("super_admin"), "my_roles() returns super_admin", roles);
const dash = (await db.query("select public.dashboard_summary() d")).rows[0].d;
ok(dash.employee?.emp_code === "BTX-001" && dash.headcount === 1 && dash.my_leave_balances.length > 0, "dashboard_summary works", { emp: dash.employee, headcount: dash.headcount });
const hr = (await db.query("select public.hr_dashboard() d")).rows[0].d;
ok(hr.headcount?.active === 1 && hr.alerts, "hr_dashboard works", hr.headcount);
const pol = (await db.query("select count(*)::int n from public.policy_documents")).rows[0].n;
ok(pol === 7, "admin can read the policies", pol);
await db.exec("reset role");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
