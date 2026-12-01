// Run against development only: node scripts/performance-api.test.mjs
// Creates temporary rows, exercises the real API, then removes only its own rows.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createDevelopmentAccessSession } from "./development-access-session.mjs";
const require = createRequire(new URL("../lib/db/package.json", import.meta.url));
const { Pool } = require("pg");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const base = "http://localhost:80/api";
const created = [];
let original = [];
let historyMonth;
const ownHistoryHeaders = [];
const auth = await createDevelopmentAccessSession();

async function request(path, method = "GET", body, expected = 200) {
  const res = await fetch(base + path, {
    method, headers: { "Content-Type": "application/json", ...auth.headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  assert.equal(res.status, expected, `${method} ${path}: ${res.status} ${await (res.status === expected ? Promise.resolve("") : res.text())}`);
  return res.status === 204 ? null : res.json();
}
async function versions() {
  return new Map((await pool.query("SELECT id,xmin::text AS version FROM employees WHERE archived=false")).rows.map(e => [e.id, e.version]));
}
async function unchanged(before, except = []) {
  const after = await versions();
  for (const [id, version] of before) {
    if (!except.includes(id)) assert.equal(after.get(id), version, `Employee ${id} should not be rewritten`);
  }
}

try {
  for (let year = 2001; year < 2021; year++) {
    const candidate = `${year}-02`;
    const used = await pool.query(`SELECT EXISTS(SELECT 1 FROM monthly_report_months WHERE month=$1)
      OR EXISTS(SELECT 1 FROM monthly_schedules WHERE month=$1)
      OR EXISTS(SELECT 1 FROM monthly_evaluations WHERE month=$1)
      OR EXISTS(SELECT 1 FROM evaluations WHERE date>=($1||'-01')::date AND date<(($1||'-01')::date+interval '1 month')) AS used`, [candidate]);
    if (!used.rows[0].used) { historyMonth = candidate; break; }
  }
  assert.ok(historyMonth, "Use an unused historical fixture month.");
  original = await request("/employees");
  for (const name of ["Order test A", "Order test B"]) {
    const before = await versions();
    const employee = await request("/employees", "POST", { name, shift: "morning" }, 201);
    created.push(employee.id);
    await unchanged(before);
  }
  const all = [...original.map(e => e.id), ...created];
  const reversed = [...all].reverse();
  assert.deepEqual((await request("/employees/order", "PUT", { employeeIds: reversed })).map(e => e.id), reversed);
  assert.deepEqual((await request("/employees")).map(e => e.id), reversed, "Order survives a new GET");
  await request("/employees/order", "PUT", { employeeIds: [created[0], created[0]] }, 400);
  await request("/employees/order", "PUT", { employeeIds: [created[0]] }, 400);
  await request(`/employees/${created[0]}`, "PUT", { name: "Order test A", shift: "night", sortOrder: 0 });
  assert.equal((await request("/employees"))[0].id, created[0], "Position field moves an employee");
  let before = await versions();
  await request(`/employees/${created[0]}`, "PUT", { name: "Order test A renamed", shift: "night", sortOrder: 0 });
  await unchanged(before, [created[0]]);
  before = await versions();
  await request(`/employees/${created[0]}`, "PUT", { name: "Order test A", shift: "night" });
  await unchanged(before, [created[0]]);
  const currentOrder = (await request("/employees")).map(e => e.id);
  before = await versions();
  await request("/employees/order", "PUT", { employeeIds: currentOrder });
  await unchanged(before);
  const swapped = [...currentOrder];
  [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
  await request("/employees/order", "PUT", { employeeIds: swapped });
  await unchanged(before, swapped.slice(0, 2));

  // Concurrent append/move requests are serialized by the roster transaction,
  // not by individual employee writes, and preserve every saved employee.
  const appended = await Promise.all(["C", "D"].map(name =>
    request("/employees", "POST", { name: `Order test ${name}`, shift: "morning" }, 201)));
  created.push(...appended.map(e => e.id));
  const withAppends = (await request("/employees")).map(e => e.id);
  assert.deepEqual(withAppends.slice(0, swapped.length), swapped);
  assert.deepEqual(new Set(withAppends.slice(swapped.length)), new Set(appended.map(e => e.id)));
  function move(ids, id, position) {
    const result = ids.filter(i => i !== id);
    result.splice(position, 0, id);
    return result;
  }
  await Promise.all(appended.map((e, index) =>
    request(`/employees/${e.id}`, "PUT", { name: e.name, shift: e.shift, sortOrder: index })));
  const concurrentOrder = (await request("/employees")).map(e => e.id);
  const serialA = move(move(withAppends, appended[0].id, 0), appended[1].id, 1);
  const serialB = move(move(withAppends, appended[1].id, 1), appended[0].id, 0);
  assert.ok([serialA, serialB].some(ids => ids.every((id, i) => concurrentOrder[i] === id)));

  const values = { employeeId: created[0], tasks: 7, tickets: 14, quality: 5, communication: 5, teamwork: 5, initiative: 5, problemSolving: 5, timeManagement: 5, compliance: 5, achievement: 5 };
  const report = await request("/report");
  const first = await request("/monthly-evaluations", "POST", values);
  assert.equal(first.month, report.currentMonth, "Omitted month defaults to the current Riyadh month");
  assert.equal(first.score, 100);
  const second = await request("/monthly-evaluations", "POST", { ...values, quality: 1 });
  assert.equal(second.id, first.id, "Current monthly evaluation is upserted");
  assert.equal(second.score, 90);
  await request(`/monthly-evaluations/${first.id}`, "PUT", { ...values, tasks: 9 });
  await request("/monthly-evaluations", "POST", { ...values, tasks: -1 }, 400);
  await request("/monthly-evaluations", "POST", { ...values, quality: 6 }, 400);

  // Historical membership must be evidenced before the first report freezes it.
  const historicalSchedule = await request(`/schedules?month=${historyMonth}`);
  await request(`/schedules/${historyMonth}`, "PUT", {
    revision: historicalSchedule.revision, shifts: historicalSchedule.shifts,
    employees: (await request("/employees")).filter(e => created.includes(e.id)).map(e => ({
      employeeId: e.id, name: e.name, jobPosition: e.jobPosition, defaultShift: e.shift, weeklyDaysOff: [], overrides: [],
    })),
  });
  const past = `${historyMonth}-03`;
  const inserted = await pool.query(
    `INSERT INTO evaluations (employee_id,date,tasks,tickets,quality,communication,teamwork,initiative,problem_solving,time_management,compliance,achievement,score)
     VALUES ($1,$2,7,14,5,5,5,5,5,5,5,5,100) RETURNING id`,
    [created[0], past],
  );
  const oldId = inserted.rows[0].id;
  await request(`/evaluations/${oldId}`, "PUT", values, 410);
  await request(`/evaluations/${oldId}`, "DELETE", undefined, 410);
  const statistics = await request("/statistics?range=all");
  const month = statistics.find(s => s.month === historyMonth);
  assert.ok(month);
  assert.equal(month.averageScore, 100);
  assert.equal(month.evaluations, 1);
  assert.ok(statistics.every(s => s.month < report.today.slice(0, 7)), "Only completed calendar months");
  assert.ok((await request("/report")).evaluations.every(e => e.month === report.currentMonth), "Bare reports default to the current Riyadh month");
  await request("/report?month=", "GET", undefined, 400);
  await request("/report?date=", "GET", undefined, 400);
  await request("/report?month=2001-13", "GET", undefined, 400);
  await request(`/report?date=${historyMonth}-30`, "GET", undefined, 400);
  const nextDay = `${historyMonth}-04`;
  await pool.query(
    `INSERT INTO evaluations (employee_id,date,tasks,tickets,quality,communication,teamwork,initiative,problem_solving,time_management,compliance,achievement,score)
     VALUES ($1,$2,1,2,0,0,0,0,0,0,0,0,0), ($3,$4,7,14,5,5,5,5,5,5,5,5,100)`,
    [created[0], nextDay, created[1], past],
  );
  const monthly = await request(`/report?month=${historyMonth}&date=${past}`);
  assert.ok(monthly.evaluations.every(e => e.month === historyMonth));
  assert.equal(monthly.evaluations.find(e => e.employeeId === created[0]).quality, 2.5, "Legacy date URLs resolve to monthly aggregates.");
  assert.deepEqual(await request(`/report/dates?month=${historyMonth}&shift=night`), [nextDay, past]);
  assert.deepEqual(await request(`/report/dates?month=${historyMonth}&shift=morning`), [past]);
  assert.deepEqual(await request("/report/dates?month=1900-01"), []);
  await request("/report/dates", "GET", undefined, 400);
  await request("/report/dates?month=invalid", "GET", undefined, 400);
  await request("/report/dates?month=2001-02&shift=invalid", "GET", undefined, 400);
  assert.equal((await request(`/report?month=${historyMonth}`)).evaluations.filter(e => created.includes(e.employeeId)).length, 2, "Only one monthly aggregate per employee");
  assert.equal((await request("/statistics?range=all")).find(s => s.month === historyMonth).averageScore, 75, "Monthly average weights employee monthly means equally, not daily rows");
  for (const range of ["6", "12"]) {
    const start = new Date(`${report.today.slice(0, 7)}-01T00:00:00Z`);
    start.setUTCMonth(start.getUTCMonth() - Number(range) - 1);
    const startMonth = start.toISOString().slice(0, 7);
    const priorHeader = await pool.query("SELECT 1 FROM monthly_report_months WHERE month=$1", [startMonth]);
    if (!priorHeader.rowCount) ownHistoryHeaders.push(startMonth);
    await pool.query(
      `INSERT INTO evaluations (employee_id,date,tasks,tickets,quality,communication,teamwork,initiative,problem_solving,time_management,compliance,achievement,score)
       VALUES ($1,$2,1,2,4,4,4,4,4,4,4,4,80)`,
      [created[1], start.toISOString().slice(0, 10)],
    );
    const bounded = await request(`/statistics?range=${range}`);
    const expected = (await request("/statistics?range=all")).filter(s => s.month >= start.toISOString().slice(0, 7));
    assert.deepEqual(bounded, expected, `${range}-month response includes only its range plus a comparison month`);
    if (!priorHeader.rowCount) assert.ok(bounded.some(s => s.month === startMonth), "Extra preceding comparison month is included at the inclusive boundary");
    if (range === "12") assert.deepEqual(await request("/statistics"), bounded, "Statistics default to a bounded range");
  }
  await request("/statistics?range=invalid", "GET", undefined, 400);
  // Authorization runs on every metadata/statistics request, even after a successful read.
  const grant = await pool.query("SELECT id FROM access_users WHERE clerk_user_id=$1", [auth.userId]);
  await pool.query("UPDATE access_users SET status='disabled' WHERE id=$1", [grant.rows[0].id]);
  try {
    await request("/statistics?range=all", "GET", undefined, 403);
    await request(`/report/dates?month=${historyMonth}`, "GET", undefined, 403);
  } finally {
    await pool.query("UPDATE access_users SET status='active' WHERE id=$1", [grant.rows[0].id]);
  }

  await request(`/employees/${created[0]}`, "DELETE", undefined, 204);
  assert.ok(!(await request("/employees")).some(e => e.id === created[0]), "Archived employee is absent from active roster");
  const afterArchive = (await request("/employees")).map(e => e.id);
  before = await versions();
  const afterGap = await request("/employees", "POST", { name: "Order test after archive", shift: "morning" }, 201);
  created.push(afterGap.id);
  assert.deepEqual((await request("/employees")).map(e => e.id), [...afterArchive, afterGap.id], "Append preserves gaps without changing saved order");
  await unchanged(before);
  const history = await request(`/report?month=${historyMonth}`);
  assert.ok(history.evaluations.some(e => e.employeeId === created[0] && e.source === "legacy"), "Employee removal preserves history");
  assert.ok(history.employees.some(e => e.id === created[0]), "Archived employee still has a name in historical reports");
  assert.deepEqual(await request(`/report/dates?month=${historyMonth}&shift=night`), [nextDay, past], "Date metadata preserves archived employees");
  assert.equal((await request("/statistics?range=all")).find(s => s.month === historyMonth).averageScore, 75);
  console.log("PASS: order, validation, server month, original daily write protection, monthly aggregation, date metadata, safe report default, bounded statistics, equal employee weighting, archive retention and fresh authorization.");
} finally {
  if (created.length) await pool.query("DELETE FROM employees WHERE id = ANY($1::int[])", [created]);
  if (historyMonth) {
    await pool.query("DELETE FROM monthly_schedules WHERE month=$1", [historyMonth]);
    await pool.query("DELETE FROM monthly_report_months WHERE month=$1", [historyMonth]);
  }
  for (const month of ownHistoryHeaders) {
    await pool.query(`DELETE FROM monthly_report_months WHERE month=$1
      AND NOT EXISTS(SELECT 1 FROM monthly_report_rosters WHERE month=$1)`, [month]);
  }
  if (original.length) {
    await request("/employees/order", "PUT", { employeeIds: original.map(e => e.id) });
  }
  await pool.end();
  await auth.cleanup();
}
