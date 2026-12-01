// Development only. Preserves original records; all fixtures are cleaned by exact ID/month.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createDevelopmentAccessSession } from "./development-access-session.mjs";
const requireDb = createRequire(new URL("../lib/db/package.json", import.meta.url));
const { Pool } = requireDb("pg");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const employeeIds = [];
const ownMonths = [];
let auth;
async function request(path, method = "GET", body, expected = 200) {
  const response = await fetch(`http://localhost:80/api${path}`, {
    method, headers: { "Content-Type": "application/json", ...auth.headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  assert.equal(response.status, expected, `${method} ${path}: ${response.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}
const fields = value => ({
  tasks: 10, tickets: 20, quality: value, communication: value, teamwork: value, initiative: value,
  problemSolving: value, timeManagement: value, compliance: value, achievement: value,
});
async function daily(employeeId, date, value, tasks = 10) {
  await pool.query(`INSERT INTO evaluations
    (employee_id,date,tasks,tickets,quality,communication,teamwork,initiative,problem_solving,time_management,compliance,achievement,score)
    VALUES($1,$2,$3,20,$4,$4,$4,$4,$4,$4,$4,$4,$5)`, [employeeId, date, tasks, value, value * 20]);
}
async function unusedMonth(startYear) {
  for (let year = startYear; year < startYear + 10; year++) {
    const month = `${year}-03`;
    const result = await pool.query(`SELECT (
      EXISTS(SELECT 1 FROM monthly_schedules WHERE month=$1) OR
      EXISTS(SELECT 1 FROM monthly_report_months WHERE month=$1) OR
      EXISTS(SELECT 1 FROM monthly_evaluations WHERE month=$1) OR
      EXISTS(SELECT 1 FROM evaluations WHERE date >= ($1||'-01')::date AND date < (($1||'-01')::date + interval '1 month'))
    ) AS used`, [month]);
    if (!result.rows[0].used) return month;
  }
  throw new Error("No unused fixture month available.");
}
const payload = s => ({ revision: s.revision, shifts: s.shifts, employees: s.employees });
try {
  auth = await createDevelopmentAccessSession();
  const currentMonth = (await request("/report")).currentMonth;
  const pastMonth = await unusedMonth(1905);
  const futureMonth = await unusedMonth(2090);
  const a = await request("/employees", "POST", { name: "Monthly regression A", shift: "morning" }, 201);
  employeeIds.push(a.id);
  const b = await request("/employees", "POST", { name: "Monthly regression B", shift: "night" }, 201);
  employeeIds.push(b.id);
  let future = await request(`/schedules?month=${futureMonth}`);
  future.employees.find(e => e.employeeId === a.id).weeklyDaysOff = [5, 6];
  future.employees.find(e => e.employeeId === a.id).overrides = [{ day: 1, assignment: "vacation" }];
  future = await request(`/schedules/${futureMonth}`, "PUT", payload(future));
  ownMonths.push(futureMonth);
  const past = await request(`/schedules?month=${pastMonth}`);
  await request(`/schedules/${pastMonth}`, "PUT", payload(past));
  ownMonths.push(pastMonth);
  const c = await request("/employees", "POST", { name: "Monthly regression C", shift: "night" }, 201);
  employeeIds.push(c.id);
  const synced = await request(`/schedules?month=${futureMonth}`);
  assert.ok(synced.employees.some(e => e.employeeId === c.id), "New employee auto-added to saved upcoming schedule.");
  assert.deepEqual(synced.employees.find(e => e.employeeId === a.id).weeklyDaysOff, [5, 6]);
  assert.equal(synced.employees.find(e => e.employeeId === a.id).overrides[0].assignment, "vacation");
  assert.ok(!(await request(`/schedules?month=${pastMonth}`)).employees.some(e => e.employeeId === c.id), "Past roster unchanged.");
  await daily(a.id, `${currentMonth}-01`, 2, 10);
  await daily(a.id, `${currentMonth}-02`, 4, 30);
  await daily(a.id, `${pastMonth}-01`, 2, 10);
  await daily(a.id, `${pastMonth}-02`, 4, 30);
  await daily(b.id, `${pastMonth}-01`, 5, 50);
  const rawBefore = await pool.query("SELECT id,xmin::text AS version FROM evaluations WHERE employee_id=ANY($1) ORDER BY id", [employeeIds]);
  let report = await request("/report");
  const aggregate = report.evaluations.find(e => e.employeeId === a.id);
  assert.equal(aggregate.source, "legacy");
  assert.equal(aggregate.id, null);
  assert.equal(aggregate.quality, 3);
  assert.equal(aggregate.tasks, 40);
  assert.equal(aggregate.score, 60);
  let saved = await request("/monthly-evaluations", "POST", {
    ...fields(4), employeeId: a.id, tasks: 777, tickets: 888, expectedMonth: currentMonth,
    date: "2000-01-01",
  });
  assert.equal(saved.month, currentMonth, "Recording month is server-owned.");
  assert.equal(saved.score, 80);
  const again = await request("/monthly-evaluations", "POST", {
    ...fields(4), employeeId: a.id, tasks: 1234567, tickets: 0, expectedMonth: currentMonth,
  });
  assert.equal(again.id, saved.id, "Exactly one monthly record per employee.");
  assert.equal(again.score, saved.score, "Counts do not affect score.");
  report = await request("/report");
  assert.equal(report.evaluations.filter(e => e.employeeId === a.id).length, 1);
  assert.equal(report.evaluations.find(e => e.employeeId === a.id).tasks, 1234567, "Monthly replacement never adds legacy totals twice.");
  await request("/monthly-evaluations", "POST", { ...fields(4), employeeId: a.id, expectedMonth: pastMonth }, 409);
  await request("/monthly-evaluations", "POST", { ...fields(6), employeeId: a.id }, 400);
  await request("/evaluations", "POST", { ...fields(4), employeeId: a.id }, 410);
  const archivedReport = await request(`/report?month=${pastMonth}&includeArchived=true`);
  assert.equal(archivedReport.evaluations.filter(e => employeeIds.includes(e.employeeId)).length, 2);
  const statistics = (await request("/statistics?range=all")).find(e => e.month === pastMonth);
  assert.equal(statistics.evaluatedEmployees, 2);
  assert.equal(statistics.evaluations, 2, "Statistics count monthly evaluations, not old daily records.");
  assert.equal(statistics.averageScore, 80);
  const old = await pool.query(`INSERT INTO monthly_evaluations
    (employee_id,month,tasks,tickets,quality,communication,teamwork,initiative,problem_solving,time_management,compliance,achievement,score)
    VALUES($1,$2,40,40,3,3,3,3,3,3,3,3,60) RETURNING id`, [a.id, pastMonth]);
  const corrected = await request(`/monthly-evaluations/${old.rows[0].id}`, "PUT", { ...fields(4), employeeId: a.id, month: pastMonth });
  assert.equal(corrected.month, pastMonth);
  assert.equal(corrected.score, 80, "Past month is editable without changing its month.");
  await request(`/monthly-evaluations/${old.rows[0].id}`, "PUT", { ...fields(4), employeeId: a.id, month: currentMonth }, 400);
  await request(`/monthly-evaluations/${old.rows[0].id}`, "DELETE", undefined, 403);
  await request("/monthly-evaluations", "POST", { ...fields(4), employeeId: a.id, month: futureMonth }, 403);
  await pool.query("UPDATE access_users SET role='viewer' WHERE clerk_user_id=$1", [auth.userId]);
  await request("/monthly-evaluations", "POST", { ...fields(4), employeeId: a.id }, 403);
  await request("/monthly-evaluations", "POST", { ...fields(4), employeeId: a.id, month: pastMonth }, 403);
  await request(`/schedules/${pastMonth}`, "PUT", payload(await request(`/schedules?month=${pastMonth}`)), 403);
  await pool.query("UPDATE access_users SET role='evaluator' WHERE clerk_user_id=$1", [auth.userId]);
  const pastUpdate = await request("/monthly-evaluations", "POST", { ...fields(3), employeeId: b.id, month: pastMonth, expectedMonth: pastMonth });
  const samePast = await request("/monthly-evaluations", "POST", { ...fields(2), employeeId: b.id, month: pastMonth, expectedMonth: pastMonth });
  assert.equal(samePast.id, pastUpdate.id, "Evaluator edits one past monthly record, including legacy replacement.");
  const pastReport = await request(`/report?month=${pastMonth}&includeArchived=true`);
  assert.equal(pastReport.evaluations.find(e => e.employeeId === b.id).score, 40);
  assert.equal((await request("/statistics?range=all")).find(e => e.month === pastMonth).averageScore, 60, "Statistics use corrected past-month scores immediately.");
  const priorSchedule = await request(`/schedules?month=${pastMonth}`);
  priorSchedule.shifts[0].startTime = "09:00";
  const evaluatorSchedule = await request(`/schedules/${pastMonth}`, "PUT", payload(priorSchedule));
  assert.equal(evaluatorSchedule.shifts[0].startTime, "09:00", "Evaluator can edit the monthly shift schedule.");
  await request("/employees", "POST", { name: "Forbidden", shift: "morning" }, 403);
  await request(`/employees/${a.id}`, "DELETE", undefined, 403);
  await request("/access/users", "GET", undefined, 403);
  await request(`/monthly-evaluations/${saved.id}`, "PUT", { ...fields(4), employeeId: a.id });
  await request(`/monthly-evaluations/${saved.id}`, "DELETE", undefined, 403);
  await pool.query("UPDATE access_users SET role='admin' WHERE clerk_user_id=$1", [auth.userId]);
  await request(`/monthly-evaluations/${saved.id}`, "DELETE", undefined, 204);
  assert.ok(!(await request("/report")).evaluations.some(e => e.employeeId === a.id), "Deleting monthly evaluation does not resurrect old daily aggregate.");
  saved = await request("/monthly-evaluations", "POST", { ...fields(4), employeeId: a.id });
  await request(`/employees/${a.id}`, "DELETE", undefined, 204);
  assert.ok(!(await request("/report")).employees.some(e => e.id === a.id), "Removed employee leaves active report.");
  assert.ok((await request("/report?includeArchived=true")).evaluations.some(e => e.employeeId === a.id), "Monthly archive preserves removed employee.");
  assert.ok(!(await request(`/schedules?month=${futureMonth}`)).employees.some(e => e.employeeId === a.id), "Removal syncs saved live schedule.");
  assert.ok((await request(`/schedules?month=${pastMonth}`)).employees.some(e => e.employeeId === a.id), "Historical schedule preserves employee.");
  const archivedCorrection = await request("/monthly-evaluations", "POST", {
    ...fields(5), employeeId: a.id, month: pastMonth, expectedMonth: pastMonth,
  });
  assert.equal(archivedCorrection.score, 100, "Past evaluations of archived employees remain editable.");
  assert.ok((await request(`/report?month=${pastMonth}`)).employees.some(e => e.id === a.id));
  const normalized = await request(`/schedules/${futureMonth}`, "PUT", payload(synced));
  assert.ok(!normalized.employees.some(e => e.employeeId === a.id), "Stale schedule save cannot reintroduce removed employee.");
  const rawAfter = await pool.query("SELECT id,xmin::text AS version FROM evaluations WHERE employee_id=ANY($1) ORDER BY id", [employeeIds]);
  assert.deepEqual(rawAfter.rows, rawBefore.rows, "Original daily records were never edited, migrated or deleted.");
  console.log("PASS: single monthly upsert, count-only Tasks/Tickets, legacy monthly aggregation and replacement, archived data retention, month/role guards, automatic roster add/remove and unchanged originals.");
} finally {
  for (const month of ownMonths) {
    await pool.query("DELETE FROM monthly_schedules WHERE month=$1", [month]);
    await pool.query("DELETE FROM monthly_report_months WHERE month=$1", [month]);
  }
  if (employeeIds.length) {
    await pool.query("DELETE FROM monthly_evaluations WHERE employee_id=ANY($1)", [employeeIds]);
    await pool.query("DELETE FROM evaluations WHERE employee_id=ANY($1)", [employeeIds]);
    await pool.query("DELETE FROM employees WHERE id=ANY($1)", [employeeIds]);
  }
  if (auth) await auth.cleanup();
  await pool.end();
}
