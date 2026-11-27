// Real development Clerk sessions. No email delivery, real-owner changes or
// authentication bypasses. Every fixture is removed, including removal markers.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createDevelopmentAccessSession } from "./development-access-session.mjs";
const require = createRequire(new URL("../lib/db/package.json", import.meta.url));
const { Pool } = require("pg");
let admin, registrant, legacy, pool;

async function request(session, path, { method = "GET", body, expected = 200, code } = {}) {
  const response = await fetch(`http://localhost:80/api${path}`, {
    method, headers: { ...session.headers, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  assert.equal(response.status, expected, `${method} ${path}: unexpected ${response.status}`);
  const result = response.status === 204 ? null : await response.json();
  if (code) assert.equal(result.code, code);
  return result;
}
async function record(session) {
  return (await pool.query("SELECT * FROM access_users WHERE email=$1", [session.email])).rows[0];
}
try {
  admin = await createDevelopmentAccessSession();
  registrant = await createDevelopmentAccessSession("viewer", { register: false });
  legacy = await createDevelopmentAccessSession("viewer", { register: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  assert.equal(await record(registrant), undefined);
  await Promise.all([1, 2, 3].map(() => request(registrant, "/access/me", { expected: 403, code: "pending_approval" })));
  const pending = await record(registrant);
  assert.equal(pending.status, "pending");
  assert.equal(pending.clerk_user_id, registrant.userId);
  assert.equal(pending.role, "viewer");
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM access_users WHERE email=$1", [registrant.email])).rows[0].n, 1);
  for (const path of ["/report", "/employees", "/statistics", "/access/users"]) {
    await request(registrant, path, { expected: 403, code: "pending_approval" });
  }
  await request(registrant, `/access/users/${pending.id}`, { method: "PATCH", body: { enabled: true, role: "admin" }, expected: 403 });
  await request(registrant, "/access/request", { method: "POST", body: { role: "admin", enabled: true, email: admin.email }, expected: 202 });
  assert.equal((await record(registrant)).status, "pending");
  assert.equal((await record(registrant)).role, "viewer");
  assert.ok((await request(admin, "/access/users")).some(u => u.id === pending.id && u.status === "pending"));
  await request(admin, "/access/users", { method: "POST", body: { email: registrant.email }, expected: 410 });
  await request(admin, `/access/users/${pending.id}/resend`, { method: "POST", expected: 410 });

  // Neither assigning a role alone nor omitting a role may activate a request.
  await request(admin, `/access/users/${pending.id}`, { method: "PATCH", body: { role: "editor" } });
  assert.equal((await record(registrant)).status, "pending");
  await request(registrant, "/report", { expected: 403 });
  await request(admin, `/access/users/${pending.id}`, { method: "PATCH", body: { enabled: true }, expected: 400 });
  await request(admin, `/access/users/${pending.id}`, { method: "PATCH", body: { enabled: true, role: "admin" }, expected: 400 });
  await request(admin, `/access/users/${pending.id}`, { method: "PATCH", body: { enabled: true, role: "evaluator" } });
  const active = await request(registrant, "/access/me");
  assert.equal(active.user.role, "evaluator");
  assert.equal(active.permissions.writeEvaluations, true);
  assert.equal(active.permissions.manageUsers, false);
  await request(registrant, "/report");

  await request(admin, `/access/users/${pending.id}`, { method: "PATCH", body: { enabled: false } });
  await request(registrant, "/access/me", { expected: 403, code: "access_disabled" });
  await request(registrant, "/access/request", { method: "POST", body: { enabled: true }, expected: 403, code: "access_disabled" });
  assert.equal((await record(registrant)).status, "disabled");
  await request(admin, `/access/users/${pending.id}`, { method: "PATCH", body: { enabled: true, role: "viewer" } });
  assert.equal((await request(registrant, "/access/me")).user.role, "viewer");
  await request(registrant, "/evaluations", { method: "POST", body: {}, expected: 403 });
  await request(admin, `/access/users/${pending.id}`, { method: "DELETE", expected: 204 });
  for (let n = 0; n < 3; n++) await request(registrant, "/access/me", { expected: 403, code: "access_removed" });
  assert.equal((await record(registrant)).status, "deleted");
  assert.ok(!(await request(admin, "/access/users")).some(u => u.email === registrant.email));
  await request(admin, `/access/users/${pending.id}`, { method: "PATCH", body: { enabled: true, role: "viewer" }, expected: 404 });
  await request(registrant, "/access/request", { method: "POST", body: { role: "admin", enabled: true }, expected: 202 });
  assert.equal((await record(registrant)).status, "pending");
  assert.equal((await record(registrant)).role, "viewer");
  await request(registrant, "/report", { expected: 403, code: "pending_approval" });

  // Old invitation records must not bypass the new approval requirement.
  const { rows } = await pool.query("INSERT INTO access_users(email,name,role,status) VALUES($1,'Legacy fixture','editor','invited') RETURNING id", [legacy.email]);
  await request(admin, `/access/users/${rows[0].id}`, { method: "PATCH", body: { enabled: true, role: "viewer" }, expected: 409 });
  await request(legacy, "/access/me", { expected: 403, code: "pending_approval" });
  assert.equal((await record(legacy)).status, "pending");
  await request(admin, `/access/users/${rows[0].id}`, { method: "PATCH", body: { enabled: true, role: "viewer" } });
  assert.equal((await request(legacy, "/access/me")).user.role, "viewer");
  console.log("PASS: verified open registration, idempotent pending requests, no data before approval, explicit admin role/activation, retired invitations, legacy migration, disabled and deleted access boundaries, deliberate reapplication.");
} finally {
  try { await pool?.end(); } finally {
    try { await legacy?.cleanup(); } finally {
      try { await registrant?.cleanup(); } finally { await admin?.cleanup(); }
    }
  }
}
