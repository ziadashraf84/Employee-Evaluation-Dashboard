// Development only. Real verified Clerk sessions, no auth bypasses in the app.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createDevelopmentAccessSession } from "./development-access-session.mjs";
const require = createRequire(new URL("../lib/db/package.json", import.meta.url));
const { Pool } = require("pg");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const auth = await createDevelopmentAccessSession();
let employeeId;
async function request(path, { method = "GET", body, expected = 200, origin } = {}) {
  const res = await fetch(`http://localhost:80/api${path}`, {
    method, headers: { ...auth.headers, "Content-Type": "application/json", ...(origin ? { Origin: origin } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  assert.equal(res.status, expected, `${method} ${path}: unexpected status ${res.status}`);
  return res.status === 204 ? null : res.json();
}
async function role(value) {
  await pool.query("UPDATE access_users SET role=$1 WHERE email=$2 AND is_owner=false", [value, auth.email]);
}
try {
  // Resolve an existing approved grant by verified email without changing
  // the real owner's account. New registrations are tested separately.
  await pool.query("UPDATE access_users SET clerk_user_id=NULL,status='active' WHERE email=$1 AND is_owner=false", [auth.email]);
  const claimed = await request("/access/me");
  assert.equal(claimed.user.status, "active");
  const persisted = await pool.query("SELECT clerk_user_id FROM access_users WHERE email=$1", [auth.email]);
  assert.equal(persisted.rows[0].clerk_user_id, auth.userId);
  // A grant copied from another environment must re-verify its email and
  // resolve this environment's Clerk identity, not trust the copied user ID.
  await pool.query("UPDATE access_users SET clerk_user_id=$1,clerk_realm='production' WHERE email=$2 AND is_owner=false", [`foreign-${auth.userId}`, auth.email]);
  const rebound = await request("/access/me");
  assert.equal(rebound.user.status, "active");
  const identity = await pool.query("SELECT clerk_user_id,clerk_realm FROM access_users WHERE email=$1", [auth.email]);
  assert.equal(identity.rows[0].clerk_user_id, auth.userId);
  assert.equal(identity.rows[0].clerk_realm, "development");
  await request("/access/users");
  await request("/report", { origin: "https://untrusted.example.com", expected: 403 });

  await role("editor");
  await request("/access/users", { expected: 403 });
  await request("/access/users", { method: "POST", body: {}, expected: 403 });
  const employee = await request("/employees", { method: "POST", body: { name: "Access regression fixture", shift: "morning" }, expected: 201 });
  employeeId = employee.id;
  await request(`/employees/${employeeId}`, { method: "PUT", body: { name: "Access regression edited", shift: "night" } });

  await role("evaluator");
  const evaluator = await request("/access/me");
  assert.equal(evaluator.permissions.writeEvaluations, true);
  assert.equal(evaluator.permissions.editEmployees, false);
  assert.equal(evaluator.permissions.editSchedules, true);
  assert.equal(evaluator.permissions.manageUsers, false);
  await request("/access/users", { expected: 403 });
  await request("/employees", { method: "POST", body: {}, expected: 403 });
  await request("/employees/order", { method: "PUT", body: {}, expected: 403 });
  const input = { employeeId, tasks: 1, tickets: 2, quality: 5, communication: 5, teamwork: 5, initiative: 5, problemSolving: 5, timeManagement: 5, compliance: 5, achievement: 5 };
  const evaluation = await request("/monthly-evaluations", { method: "POST", body: input });
  assert.equal(evaluation.score, 100);
  const edited = await request(`/monthly-evaluations/${evaluation.id}`, { method: "PUT", body: { ...input, quality: 1 } });
  assert.equal(edited.score, 90);
  await request(`/monthly-evaluations/${evaluation.id}`, { method: "DELETE", expected: 403 });

  await role("viewer");
  const viewer = await request("/access/me");
  assert.equal(viewer.permissions.exportReports, true);
  assert.equal(viewer.permissions.writeEvaluations, false);
  assert.equal(viewer.permissions.editSchedules, false);
  for (const path of ["/report", "/employees", "/statistics"]) await request(path);
  for (const [path, method] of [["/monthly-evaluations", "POST"], [`/monthly-evaluations/${evaluation.id}`, "PUT"], [`/employees/${employeeId}`, "DELETE"]]) {
    await request(path, { method, body: input, expected: 403 });
  }
  await pool.query("UPDATE access_users SET status='disabled' WHERE email=$1 AND is_owner=false", [auth.email]);
  await request("/report", { expected: 403 });
  await request("/access/me", { expected: 403 });
  // A verified identity without a grant becomes pending, never auto-approved.
  await pool.query("DELETE FROM access_users WHERE email=$1 AND is_owner=false", [auth.email]);
  await request("/access/me", { expected: 403 });
  const anonymous = await fetch("http://localhost:80/api/report");
  assert.equal(anonymous.status, 401);
  console.log("PASS: approved identity resolution, editor/evaluator/viewer permissions, evaluator save/update, cross-origin denial, immediate disable, pending-registration and anonymous denial.");
} finally {
  if (employeeId) await pool.query("DELETE FROM employees WHERE id=$1", [employeeId]);
  await pool.end();
  await auth.cleanup();
}
