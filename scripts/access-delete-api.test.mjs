// Development-only deletion tests. Only synthetic accounts and records are removed.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { createDevelopmentAccessSession } from "./development-access-session.mjs";
const require = createRequire(new URL("../lib/db/package.json", import.meta.url));
const { Pool } = require("pg");
const { clerkClient } = createRequire(new URL("../artifacts/api-server/package.json", import.meta.url))("@clerk/express");
let admin, target, replacement, legacy, foreign, pool, employeeId;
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
  const evaluation = await request("/monthly-evaluations", "POST", input, 200, target);
  // Existing role assignment, disabling and re-enabling must still work.
  await request(`/access/users/${user.user.id}`, "PATCH", { enabled: false });
  await request("/access/me", "GET", undefined, 403, target);
  await request(`/access/users/${user.user.id}`, "PATCH", { enabled: true, role: "viewer" });
  assert.equal((await request("/access/me", "GET", undefined, 200, target)).user.role, "viewer");

  for (const id of [fixtures[0], fixtures[1], user.user.id]) {
    await request(`/access/users/${id}`, "DELETE", undefined, 204);
    await request(`/access/users/${id}`, "DELETE", undefined, 404);
  }
  await request("/access/me", "GET", undefined, 401, target);
  await request("/report", "GET", undefined, 401, target);
  const list = await request("/access/users");
  assert.ok(!list.some(u => [fixtures[0], fixtures[1], user.user.id].includes(u.id)));
  const kept = await pool.query("SELECT e.score FROM monthly_evaluations e JOIN employees p ON p.id=e.employee_id WHERE e.id=$1 AND p.id=$2", [evaluation.id, employeeId]);
  assert.equal(kept.rows[0].score, 100, "Deleting a user preserves their recorded evaluations and employee data");
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM access_users WHERE email=$1", [target.email])).rows[0].n, 0);
  await assert.rejects(() => clerkClient.users.getUser(target.userId), e => e.status === 404);
  await Promise.all([1, 2, 3].map(() => request("/access/me", "GET", undefined, 401, target)));
  await request("/access/request", "POST", {}, 401, target);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM access_users WHERE email=$1", [target.email])).rows[0].n, 0, "Old session polling must not recreate a deleted grant");

  // This fails at Clerk creation if the email is still reserved by the old user.
  replacement = await createDevelopmentAccessSession("viewer", { register: false, reuseEmail: target.email });
  assert.notEqual(replacement.userId, target.userId);
  await request("/access/me", "GET", undefined, 403, replacement);
  const fresh = (await pool.query("SELECT id,status,role FROM access_users WHERE email=$1", [target.email])).rows[0];
  assert.notEqual(fresh.id, user.user.id);
  assert.equal(fresh.status, "pending");
  assert.equal(fresh.role, "viewer");
  await request("/access/me", "GET", undefined, 401, target);
  await request(`/access/users/${fresh.id}`, "PATCH", { enabled: true, role: "viewer" });
  await request("/access/me", "GET", undefined, 200, replacement);
  await request(`/access/users/${fresh.id}`, "DELETE", undefined, 204);

  // Recover a previously hidden soft-deleted record; self-reapplication cannot
  // restore it, and the administrator can now retry permanent deletion.
  legacy = await createDevelopmentAccessSession("viewer");
  await pool.query("UPDATE access_users SET status='deleted' WHERE email=$1", [legacy.email]);
  const legacyRow = (await request("/access/users")).find(u => u.email === legacy.email);
  assert.equal(legacyRow.status, "deleted");
  await request("/access/request", "POST", {}, 403, legacy);
  await request(`/access/users/${legacyRow.id}`, "DELETE", undefined, 204);
  await assert.rejects(() => clerkClient.users.getUser(legacy.userId), e => e.status === 404);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM access_users WHERE email=$1", [legacy.email])).rows[0].n, 0);

  // A copied foreign-realm ID is never sent for deletion to this environment.
  foreign = await createDevelopmentAccessSession("viewer");
  const foreignRow = (await pool.query("UPDATE access_users SET clerk_realm='production',clerk_user_id=$2 WHERE email=$1 RETURNING id", [foreign.email, `user_foreign_${randomUUID()}`])).rows[0];
  await request(`/access/users/${foreignRow.id}`, "DELETE", undefined, 204);
  await assert.rejects(() => clerkClient.users.getUser(foreign.userId), e => e.status === 404);
  console.log("PASS: permanent database AND Clerk deletion; same-email registration; stale-session denial; fresh approval; legacy retry; realm isolation; owner/self protection; retained employees and evaluations; unchanged role/disable controls.");
} finally {
  try {
    if (pool) {
      if (employeeId) await pool.query("DELETE FROM employees WHERE id=$1", [employeeId]);
      if (fixtures.length) await pool.query("DELETE FROM access_users WHERE id=ANY($1::int[])", [fixtures]);
      await pool.end();
    }
  } finally {
    try { await foreign?.cleanup(); } finally {
      try { await legacy?.cleanup(); } finally {
        try { await replacement?.cleanup(); } finally {
          try { await target?.cleanup(); } finally { await admin?.cleanup(); }
        }
      }
    }
  }
}
