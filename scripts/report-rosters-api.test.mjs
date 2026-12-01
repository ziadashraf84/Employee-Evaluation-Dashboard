// Development-only regression coverage. Never log credentials or alter real users.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createDevelopmentAccessSession } from "./development-access-session.mjs";
const requireDb = createRequire(new URL("../lib/db/package.json", import.meta.url));
const { Pool } = requireDb("pg");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const ownedIds = [];
const ownedMonths = [];
let auth;
async function request(path, method = "GET", data, status = 200) {
  const response = await fetch(`http://localhost:80/api${path}`, {
    method, headers: { ...auth.headers, "Content-Type": "application/json" },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
  const text = await response.text();
  assert.equal(response.status, status, `${method} ${path}: ${response.status} ${text.slice(0, 240)}`);
  return text ? JSON.parse(text) : null;
}
const criteria = (value, tasks = 10) => ({
  tasks, tickets: 20, quality: value, communication: value, teamwork: value, initiative: value,
  problemSolving: value, timeManagement: value, compliance: value, achievement: value,
});
async function unusedMonth(start) {
  for (let year = start; year < start + 20; year++) {
    const month = `${year}-05`;
    const result = await pool.query(`SELECT EXISTS(SELECT 1 FROM monthly_report_months WHERE month=$1)
      OR EXISTS(SELECT 1 FROM monthly_schedules WHERE month=$1)
      OR EXISTS(SELECT 1 FROM monthly_evaluations WHERE month=$1)
      OR EXISTS(SELECT 1 FROM evaluations WHERE date>=($1||'-01')::date AND date<(($1||'-01')::date+interval '1 month')) AS used`, [month]);
    if (!result.rows[0].used) { ownedMonths.push(month); return month; }
  }
  throw new Error("No unused fixture month.");
}
async function employee(name, jobPosition = "") {
  const created = await request("/employees", "POST", { name, jobPosition, shift: "morning" }, 201);
  ownedIds.push(created.id);
  return created;
}
async function daily(id, date, value) {
  await pool.query(`INSERT INTO evaluations
    (employee_id,date,tasks,tickets,quality,communication,teamwork,initiative,problem_solving,time_management,compliance,achievement,score)
    VALUES($1,$2,10,20,$3,$3,$3,$3,$3,$3,$3,$3,$4)`, [id, date, value, value * 20]);
}
const own = rows => rows.filter(e => ownedIds.includes(e.id));
const position = employee => ({ name: employee.name, shift: employee.shift, sortOrder: employee.sortOrder, jobPosition: employee.jobPosition });
try {
  auth = await createDevelopmentAccessSession();
  const currentMonth = (await request("/report")).currentMonth;
  const month = await unusedMonth(1920);
  const emptyMonth = await unusedMonth(1950);
  const staff = await employee("Roster regression staff", "NOC L1");
  const supervisor = await employee("Roster regression supervisor");
  const lead = await employee("Roster regression lead", "  Operation   Lead  ");
  assert.equal(lead.evaluationGroup, "lead", "Explicit titles normalize case and whitespace.");
  const schedule = await request(`/schedules?month=${month}`);
  const savedSchedule = await request(`/schedules/${month}`, "PUT", {
    revision: schedule.revision, shifts: schedule.shifts,
    employees: [staff, supervisor, lead].map((e, i) => ({
      employeeId: e.id, name: `Historical name ${i}`, defaultShift: e.shift, weeklyDaysOff: [5, 6], overrides: [],
    })),
  });
  await daily(staff.id, `${month}-01`, 3);
  await daily(supervisor.id, `${month}-02`, 5);
  await daily(lead.id, `${month}-03`, 1);
  const originals = await pool.query("SELECT id,xmin::text AS version FROM evaluations WHERE employee_id=ANY($1) ORDER BY id", [ownedIds]);
  const before = await request(`/report?month=${month}`);
  assert.equal(before.employees.find(e => e.id === staff.id).name, "Historical name 0");
  assert.ok(before.historicalNotice, "Reconstructed pre-snapshot history has a visible explanation.");
  assert.ok(!before.evaluations.some(e => e.employeeId === lead.id), "Lead values are excluded server-side.");
  const empty = await request(`/report?month=${emptyMonth}`);
  assert.equal(empty.employees.length, 0, "No fabricated historical members.");
  const updatedSupervisor = await request(`/employees/${supervisor.id}`, "PUT", {
    ...position(supervisor), name: "Current supervisor name", jobPosition: "  SuPeRvIsOr  ",
  });
  assert.equal(updatedSupervisor.evaluationGroup, "supervisor");
  const frozen = await request(`/report?month=${month}`);
  const frozenNames = own(frozen.employees).map(e => ({ ...e }));
  assert.equal(frozen.employees.find(e => e.id === staff.id).jobPosition, "NOC L1");
  assert.ok(!frozen.evaluations.some(e => e.employeeId === supervisor.id), "First explicit classification also protects unclassified legacy scores.");
  assert.ok(frozen.leaders.some(e => e.id === supervisor.id && e.name === "Historical name 1"));
  assert.ok(frozen.leaders.every(e => !("score" in e) && !("tasks" in e)), "Leadership metadata never contains evaluation fields.");
  await request(`/employees/${staff.id}`, "PUT", {
    name: "Current renamed staff", shift: "night", sortOrder: 0, jobPosition: "NOC L2",
  });
  const newcomer = await employee("Roster regression newcomer", "Custom free-text position");
  const after = await request(`/report?month=${month}&includeArchived=true`);
  assert.deepEqual(own(after.employees), frozenNames, "Name, shift, ordering, classification and membership remain frozen.");
  assert.ok(!after.employees.some(e => e.id === newcomer.id));
  assert.equal((await request(`/report?month=${emptyMonth}`)).employees.length, 0, "Empty historical month stays empty after an addition.");
  await request("/monthly-evaluations", "POST", { employeeId: newcomer.id, month, ...criteria(4) }, 404);
  await request("/monthly-evaluations", "POST", { employeeId: newcomer.id, month: emptyMonth, ...criteria(4) }, 404);
  await request("/monthly-evaluations", "POST", { employeeId: supervisor.id, month, ...criteria(4) }, 403);
  await request("/monthly-evaluations", "POST", { employeeId: lead.id, ...criteria(4) }, 403);
  const supervisorPast = await request(`/report?month=${month}&group=supervisors`);
  assert.equal(supervisorPast.employees.find(e => e.id === supervisor.id).name, "Historical name 1");
  assert.equal(supervisorPast.evaluations.find(e => e.employeeId === supervisor.id).score, 100);
  let stats = (await request("/statistics?range=all")).find(e => e.month === month);
  assert.equal(stats.evaluatedEmployees, 1);
  assert.equal(stats.averageScore, 60);
  assert.equal((await request("/statistics?range=all&group=supervisors")).find(e => e.month === month).averageScore, 100);
  assert.deepEqual(await request(`/report/dates?month=${month}`), [`${month}-01`], "Date metadata also excludes leadership evaluations.");
  assert.deepEqual(await request(`/report/dates?month=${month}&group=supervisors`), [`${month}-02`]);
  const saved = await request("/monthly-evaluations", "POST", {
    employeeId: supervisor.id, month: currentMonth, group: "supervisors", expectedMonth: currentMonth, ...criteria(4, 9000),
  });
  assert.equal(saved.score, 80, "Supervisor score excludes Tasks/Tickets.");
  await request("/report?group=all", "GET", undefined, 400);
  await pool.query("UPDATE access_users SET role='viewer' WHERE clerk_user_id=$1", [auth.userId]);
  assert.equal((await request("/access/me")).permissions.viewSupervisorEvaluations, false);
  for (const path of [
    `/report?month=${month}&group=supervisors`, "/report?group=supervisors&includeArchived=true",
    "/statistics?range=all&group=supervisors", `/report/dates?month=${month}&group=supervisors`,
  ]) await request(path, "GET", undefined, 403);
  for (const path of [`/report?month=${month}`, `/report?month=${month}&includeArchived=true&shift=morning`, "/report"]) {
    const report = await request(path);
    assert.ok(!report.evaluations.some(e => e.employeeId === supervisor.id || e.employeeId === lead.id));
    assert.ok(!report.employees.some(e => e.id === supervisor.id || e.id === lead.id));
  }
  await request("/monthly-evaluations", "POST", { employeeId: supervisor.id, month, group: "supervisors", ...criteria(2) }, 403);
  await request(`/monthly-evaluations/${saved.id}`, "PUT", { employeeId: supervisor.id, group: "supervisors", ...criteria(2) }, 403);
  await request(`/monthly-evaluations/${saved.id}`, "DELETE", undefined, 403);
  const viewerSchedule = await request(`/schedules?month=${month}`);
  assert.equal(viewerSchedule.employees.find(e => e.employeeId === supervisor.id).jobPosition, "SuPeRvIsOr", "Viewer may read titles, not grades, in the shift roster.");
  await request(`/schedules/${month}`, "PUT", viewerSchedule, 403);
  await pool.query("UPDATE access_users SET role='evaluator' WHERE clerk_user_id=$1", [auth.userId]);
  const correctedSupervisor = await request("/monthly-evaluations", "POST", {
    employeeId: supervisor.id, month, expectedMonth: month, group: "supervisors", ...criteria(2),
  });
  assert.equal(correctedSupervisor.score, 40);
  const same = await request("/monthly-evaluations", "POST", {
    employeeId: supervisor.id, month, group: "supervisors", ...criteria(3),
  });
  assert.equal(same.id, correctedSupervisor.id, "Historical corrections upsert rather than duplicate legacy totals.");
  await request(`/monthly-evaluations/${same.id}`, "PUT", {
    employeeId: staff.id, month, group: "supervisors", ...criteria(3),
  }, 400);
  await request(`/monthly-evaluations/${same.id}`, "PUT", {
    employeeId: supervisor.id, month: currentMonth, group: "supervisors", ...criteria(3),
  }, 400);
  const editSchedule = await request(`/schedules?month=${month}`);
  editSchedule.shifts[0].startTime = "09:15";
  editSchedule.employees.find(e => e.employeeId === supervisor.id).jobPosition = "Employee";
  const preservedSchedule = await request(`/schedules/${month}`, "PUT", editSchedule);
  assert.equal(preservedSchedule.shifts[0].startTime, "09:15", "Evaluator still edits shifts.");
  assert.equal(preservedSchedule.employees.find(e => e.employeeId === supervisor.id).jobPosition, "SuPeRvIsOr", "Schedule edits cannot reclassify protected history.");
  assert.deepEqual(preservedSchedule.employees.map(e => e.weeklyDaysOff), savedSchedule.employees.map(e => e.weeklyDaysOff));
  await request("/employees", "POST", { name: "Denied", shift: "morning" }, 403);
  await request(`/employees/${staff.id}`, "PUT", position(staff), 403);
  await request("/access/users", "GET", undefined, 403);
  await request(`/monthly-evaluations/${same.id}`, "DELETE", undefined, 403);
  await pool.query("UPDATE access_users SET role='editor' WHERE clerk_user_id=$1", [auth.userId]);
  assert.equal((await request(`/report?month=${month}&group=supervisors`)).evaluations[0].score, 60);
  await request("/access/users", "GET", undefined, 403);
  await request(`/employees/${staff.id}`, "DELETE", undefined, 204);
  assert.ok(!(await request("/report")).employees.some(e => e.id === staff.id));
  assert.deepEqual(own((await request(`/report?month=${month}`)).employees), frozenNames, "Removing staff changes only the live roster.");
  const archivedCorrection = await request("/monthly-evaluations", "POST", { employeeId: staff.id, month, ...criteria(4, 99) });
  assert.equal(archivedCorrection.score, 80);
  const historical = await request(`/report?month=${month}`);
  assert.equal(historical.employees.find(e => e.id === staff.id).name, "Historical name 0");
  assert.equal(historical.evaluations.find(e => e.employeeId === staff.id).tasks, 99);
  stats = (await request("/statistics?range=all")).find(e => e.month === month);
  assert.equal(stats.averageScore, 80);
  assert.equal(stats.tasks, 99, "Monthly replacement does not double count daily originals.");
  const finalOriginals = await pool.query("SELECT id,xmin::text AS version FROM evaluations WHERE employee_id=ANY($1) ORDER BY id", [ownedIds]);
  assert.deepEqual(finalOriginals.rows, originals.rows, "Daily originals remain untouched.");
  console.log("PASS: frozen names/order/membership, free job positions, safe legacy classification, separate supervisor reports/statistics, Viewer API protection, archived corrections, Evaluator boundaries, schedule metadata integrity and unchanged daily originals.");
} finally {
  for (const month of ownedMonths) {
    await pool.query("DELETE FROM monthly_report_months WHERE month=$1", [month]);
    await pool.query("DELETE FROM monthly_schedules WHERE month=$1", [month]);
  }
  if (ownedIds.length) await pool.query("DELETE FROM employees WHERE id=ANY($1)", [ownedIds]);
  if (auth) await auth.cleanup();
  await pool.end();
}
