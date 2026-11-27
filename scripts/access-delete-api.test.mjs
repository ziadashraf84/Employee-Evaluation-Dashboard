// Development-only deletion tests. Only synthetic accounts and records are removed.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { createDevelopmentAccessSession } from "./development-access-session.mjs";
const require = createRequire(new URL("../lib/db/package.json", import.meta.url));
const { Pool } = require("pg");
let admin, target, pool, employeeId;
const fixtures = [];

async function request(path, method = "GET", body, expected = 200, session = admin) {
  const response = await fetch(`http://localhost:80/api${path}`, {
    method, headers: { ...session.headers, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  assert.equal(response.status, expected, `${method} ${path}: unexpected ${response.status}`);
  return response.status === 204 ? null : response.json();
}
try {
  admin = await createDevelopmentAccessSession();
  target = await createDevelopmentAccessSession("viewer");
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const me = await request("/access/me");
  const user = await request("/access/me", "GET", undefined, 200, target);
  for (const [status, isOwner] of [["invited", false], ["disabled", false], ["invited", true]]) {
    const { rows } = await pool.query(
      "INSERT INTO access_users(email,name,role,status,is_owner) VALUES($1,'Deletion test fixture',$2,$3,$4) RETURNING id",
      [`delete-test-${randomUUID()}@example.com`, isOwner ? "admin" : "viewer", status, isOwner],
    );
    fixtures.push(rows[0].id);
  }
  // The protected owner here is synthetic; never attempt deletion of the real owner.
  await request(`/access/users/${me.user.id}`, "DELETE", undefined, 409);
  await request(`/access/users/${fixtures[2]}`, "DELETE", undefined, 409);
  await request("/access/users/0", "DELETE", undefined, 400);
  for (const role of ["editor", "evaluator", "viewer"]) {
    await request(`/access/users/${user.user.id}`, "PATCH", { role });
    await request(`/access/users/${fixtures[0]}`, "DELETE", undefined, 403, target);
  }
  await request(`/access/users/${user.user.id}`, "PATCH", { role: "evaluator" });
  const employee = await request("/employees", "POST", { name: "User deletion retention fixture", shift: "morning" }, 201);
  employeeId = employee.id;
  const input = { employeeId, tasks: 1, tickets: 2, quality: 5, communication: 5, teamwork: 5, initiative: 5, problemSolving: 5, timeManagement: 5, compliance: 5, achievement: 5 };
  const evaluation = await request("/evaluations", "POST", input, 200, target);
  // Existing role assignment, disabling and re-enabling must still work.
  await request(`/access/users/${user.user.id}`, "PATCH", { enabled: false });
  await request("/access/me", "GET", undefined, 403, target);
  await request(`/access/users/${user.user.id}`, "PATCH", { enabled: true, role: "viewer" });
  assert.equal((await request("/access/me", "GET", undefined, 200, target)).user.role, "viewer");

  for (const id of [fixtures[0], fixtures[1], user.user.id]) {
    await request(`/access/users/${id}`, "DELETE", undefined, 204);
    await request(`/access/users/${id}`, "DELETE", undefined, 404);
  }
  await request("/access/me", "GET", undefined, 403, target);
  await request("/report", "GET", undefined, 403, target);
  const list = await request("/access/users");
  assert.ok(!list.some(u => [fixtures[0], fixtures[1], user.user.id].includes(u.id)));
  const kept = await pool.query("SELECT e.score FROM evaluations e JOIN employees p ON p.id=e.employee_id WHERE e.id=$1 AND p.id=$2", [evaluation.id, employeeId]);
  assert.equal(kept.rows[0].score, 100, "Deleting a user preserves their recorded evaluations and employee data");

  // The identity is preserved, but returning requires a new explicit request
  // and administrator approval; automatic session polling cannot restore it.
  const requested = await request("/access/request", "POST", undefined, 202, target);
  assert.equal(requested.status, "pending");
  await request("/access/me", "GET", undefined, 403, target);
  await request(`/access/users/${user.user.id}`, "PATCH", { enabled: true, role: "viewer" });
  await request("/access/me", "GET", undefined, 200, target);
  await request(`/access/users/${user.user.id}`, "DELETE", undefined, 204);
  console.log("PASS: admin deletion for active/pending/disabled users; role restrictions; owner/self protection; immediate access loss; unchanged evaluations; role/enable controls; explicit reapplication and approval.");
} finally {
  try {
    if (pool) {
      if (employeeId) await pool.query("DELETE FROM employees WHERE id=$1", [employeeId]);
      if (fixtures.length) await pool.query("DELETE FROM access_users WHERE id=ANY($1::int[])", [fixtures]);
      await pool.end();
    }
  } finally {
    try { await target?.cleanup(); } finally { await admin?.cleanup(); }
  }
}
