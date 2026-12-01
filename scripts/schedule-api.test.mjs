// Development-only fixtures; never changes an existing saved month.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createDevelopmentAccessSession } from "./development-access-session.mjs";

const requireDb = createRequire(new URL("../lib/db/package.json", import.meta.url));
const { Pool } = requireDb("pg");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let auth;
let month;
let employeeId;
let ownMonth = false;
async function request(path, method = "GET", body, expected = 200, headers = auth.headers) {
  const response = await fetch(`http://localhost:80/api${path}`, {
    method, headers: { "Content-Type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  assert.equal(response.status, expected, `${method} ${path}: ${response.status}`);
  return response.json();
}
const input = schedule => ({
  revision: schedule.revision, shifts: schedule.shifts, employees: schedule.employees,
});
try {
  auth = await createDevelopmentAccessSession("admin");
  // Claim a currently unused historical fixture month without touching real schedules.
  for (let year = 1901; year < 2000 && !month; year++) {
    const candidate = `${year}-02`;
    const inserted = await pool.query(
      "INSERT INTO monthly_schedules(month,configuration,revision) VALUES($1,$2::jsonb,1) ON CONFLICT DO NOTHING RETURNING month",
      [candidate, JSON.stringify({
        shifts: [
          { key: "morning", startTime: "08:00", endTime: "16:00" },
          { key: "evening", startTime: "16:00", endTime: "00:00" },
          { key: "night", startTime: "00:00", endTime: "08:00" },
        ], employees: [],
      })],
    );
    if (inserted.rowCount) { month = candidate; ownMonth = true; }
  }
  assert.ok(month, "An unused fixture month must be available.");
  const employee = await pool.query(
    "INSERT INTO employees(name,shift,sort_order) VALUES('Schedule regression fixture','morning',1000000) RETURNING id",
  );
  employeeId = employee.rows[0].id;
  const url = `/schedules/${month}`;
  await request(`/schedules?month=${month}`, "GET", undefined, 401, {});
  await request("/schedules?month=2026-13", "GET", undefined, 400);
  let schedule = await request(`/schedules?month=${month}`);
  schedule.employees.push({
    employeeId, name: "Schedule regression fixture", defaultShift: "night",
    weeklyDaysOff: [5, 6], overrides: [{ day: 2, assignment: "vacation" }],
  });
  schedule.shifts[2] = { key: "night", startTime: "23:00", endTime: "07:00" };
  const firstInput = input(schedule);
  const saved = await request(url, "PUT", firstInput);
  assert.equal(saved.revision, 2);
  assert.deepEqual((await request(`/schedules?month=${month}`)).employees, saved.employees);
  await request(url, "PUT", firstInput, 409);
  await request(url, "PUT", { ...input(saved), employees: [...saved.employees, saved.employees[0]] }, 400);
  await request(url, "PUT", {
    ...input(saved), employees: [{ ...saved.employees[0], overrides: [{ day: 30, assignment: "off" }] }],
  }, 400);
  await request(url, "PUT", {
    ...input(saved), shifts: saved.shifts.map(s => ({ ...s, endTime: s.startTime })),
  }, 400);
  for (const role of ["viewer", "evaluator", "editor"]) {
    await pool.query("UPDATE access_users SET role=$1 WHERE clerk_user_id=$2", [role, auth.userId]);
    schedule = await request(`/schedules?month=${month}`);
    const canEdit = role === "editor" || role === "evaluator";
    await request(url, "PUT", input(schedule), canEdit ? 200 : 403);
  }
  schedule = await request(`/schedules?month=${month}`);
  const responses = await Promise.all([1, 2].map(() =>
    fetch(`http://localhost:80/api${url}`, {
      method: "PUT", headers: { "Content-Type": "application/json", ...auth.headers },
      body: JSON.stringify(input(schedule)),
    })));
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409], "Concurrent saves cannot overwrite each other.");
  await pool.query("UPDATE employees SET archived=true,name='Changed after snapshot' WHERE id=$1", [employeeId]);
  schedule = await request(`/schedules?month=${month}`);
  assert.equal(schedule.employees[0].name, "Schedule regression fixture");
  await request(url, "PUT", input(schedule));
  await pool.query("UPDATE access_users SET status='disabled' WHERE clerk_user_id=$1", [auth.userId]);
  await request(`/schedules?month=${month}`, "GET", undefined, 403);
  console.log("PASS: monthly schedule persistence, hours, days off, overrides, roles, validation, snapshot retention and concurrent-save protection.");
} finally {
  if (ownMonth) await pool.query("DELETE FROM monthly_schedules WHERE month=$1", [month]);
  if (employeeId) await pool.query("DELETE FROM employees WHERE id=$1", [employeeId]);
  if (auth) await auth.cleanup();
  await pool.end();
}
