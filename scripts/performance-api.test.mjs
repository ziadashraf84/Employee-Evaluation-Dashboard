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
const auth = await createDevelopmentAccessSession();

async function request(path, method = "GET", body, expected = 200) {
  const res = await fetch(base + path, {
    method, headers: { "Content-Type": "application/json", ...auth.headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  assert.equal(res.status, expected, `${method} ${path}: ${res.status} ${await (res.status === expected ? Promise.resolve("") : res.text())}`);
  return res.status === 204 ? null : res.json();
}

try {
  original = await request("/employees");
  for (const name of ["Order test A", "Order test B"]) {
    const employee = await request("/employees", "POST", { name, shift: "morning" }, 201);
    created.push(employee.id);
  }
  const all = [...original.map(e => e.id), ...created];
  const reversed = [...all].reverse();
  assert.deepEqual((await request("/employees/order", "PUT", { employeeIds: reversed })).map(e => e.id), reversed);
  assert.deepEqual((await request("/employees")).map(e => e.id), reversed, "Order survives a new GET");
  await request("/employees/order", "PUT", { employeeIds: [created[0], created[0]] }, 400);
  await request("/employees/order", "PUT", { employeeIds: [created[0]] }, 400);
  await request(`/employees/${created[0]}`, "PUT", { name: "Order test A", shift: "night", sortOrder: 0 });
  assert.equal((await request("/employees"))[0].id, created[0], "Position field moves an employee");

  const values = { employeeId: created[0], tasks: 7, tickets: 14, quality: 5, communication: 5, teamwork: 5, initiative: 5, problemSolving: 5, timeManagement: 5, compliance: 5, achievement: 5 };
  const report = await request("/report");
  const first = await request("/evaluations", "POST", { ...values, date: "2000-01-01" });
  assert.equal(first.date, report.today, "Date is server-owned");
  assert.equal(first.score, 100);
  const second = await request("/evaluations", "POST", { ...values, quality: 1 });
  assert.equal(second.id, first.id, "Today's evaluation is upserted");
  assert.equal(second.score, 90);
  await request(`/evaluations/${first.id}`, "PUT", { ...values, tasks: 9 });
  await request("/evaluations", "POST", { ...values, tasks: -1 }, 400);
  await request("/evaluations", "POST", { ...values, quality: 6 }, 400);

  const past = "2001-02-03";
  const inserted = await pool.query(
    `INSERT INTO evaluations (employee_id,date,tasks,tickets,quality,communication,teamwork,initiative,problem_solving,time_management,compliance,achievement,score)
     VALUES ($1,$2,7,14,5,5,5,5,5,5,5,5,100) RETURNING id`,
    [created[0], past],
  );
  const oldId = inserted.rows[0].id;
  await request(`/evaluations/${oldId}`, "PUT", values, 403);
  await request(`/evaluations/${oldId}`, "DELETE", undefined, 403);
  const statistics = await request("/statistics");
  const month = statistics.find(s => s.month === "2001-02");
  assert.ok(month);
  assert.equal(month.averageScore, 100);
  assert.equal(month.evaluations, 1);
  assert.ok(statistics.every(s => s.month < report.today.slice(0, 7)), "Only completed calendar months");

  await request(`/employees/${created[0]}`, "DELETE", undefined, 204);
  assert.ok(!(await request("/employees")).some(e => e.id === created[0]), "Archived employee is absent from active roster");
  const history = await request("/report?month=2001-02");
  assert.ok(history.evaluations.some(e => e.id === oldId), "Employee removal preserves history");
  assert.ok(history.employees.some(e => e.id === created[0]), "Archived employee still has a name in historical reports");
  assert.equal((await request("/statistics")).find(s => s.month === "2001-02").averageScore, 100);
  console.log("PASS: saved order, position edits, input validation, automatic date, upsert, historical read-only protection, statistics and archive retention.");
} finally {
  if (created.length) await pool.query("DELETE FROM employees WHERE id = ANY($1::int[])", [created]);
  if (original.length) {
    await request("/employees/order", "PUT", { employeeIds: original.map(e => e.id) });
  }
  await pool.end();
  await auth.cleanup();
}
