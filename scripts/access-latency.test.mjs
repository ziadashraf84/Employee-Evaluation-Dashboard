// Real PostgreSQL coordination, deterministic provider delays/failures.
// No authentication bypass is added to the running application.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
const require = createRequire(new URL("../artifacts/api-server/package.json", import.meta.url));
const { build } = require("esbuild");
assert.notEqual(process.env.NODE_ENV, "production");
await mkdir("generated-artifacts", { recursive: true });
await build({
  stdin: {
    contents: `
      export { requireIdentity } from "./artifacts/api-server/src/middlewares/access";
      export { permanentlyDeleteAccessUser } from "./artifacts/api-server/src/lib/access-deletion";
      export { default as accessRouter } from "./artifacts/api-server/src/routes/access";
      export * from "./artifacts/api-server/src/lib/access-coordination";
      export { db, pool, accessUsersTable } from "@workspace/db";
      export { eq } from "drizzle-orm";
      export { clerkClient } from "@clerk/express";
    `,
    resolveDir: new URL("../", import.meta.url).pathname,
  },
  bundle: true, platform: "node", format: "esm",
  outfile: "generated-artifacts/access-latency.mjs",
  external: ["pg-native"],
  banner: { js: "import { createRequire as _createRequire } from 'node:module'; const require = _createRequire(import.meta.url);" },
  plugins: [{
    name: "test-provider",
    setup(b) {
      b.onResolve({ filter: /^@clerk\/express$/ }, () => ({ path: "provider", namespace: "test" }));
      b.onLoad({ filter: /.*/, namespace: "test" }, () => ({
        contents: "export const clerkClient = { users: {}, invitations: {} }; export const getAuth = req => req.auth;",
      }));
    },
    // Resolve the entry's dependencies through the API package, not the root.
  }, {
    name: "entry-dependencies",
    setup(b) {
      b.onResolve({ filter: /^(@workspace\/db|drizzle-orm)$/ }, args => ({
        path: require.resolve(args.path), external: false,
      }));
    },
  }],
});
const {
  db, pool, accessUsersTable: table, eq, clerkClient, requireIdentity,
  permanentlyDeleteAccessUser: remove, accessRouter, coordinateAccess, identityKey, AccessBusyError,
} = await import("../generated-artifacts/access-latency.mjs");
const records = [];
const identities = new Map();
const calls = new Map();
let getHook, deleteHook;
function gate() {
  let open;
  const promise = new Promise(resolve => { open = resolve; });
  return { promise, open };
}
clerkClient.users.getUser = async id => {
  calls.set(id, (calls.get(id) ?? 0) + 1);
  await getHook?.(id);
  const value = identities.get(id);
  if (!value) throw Object.assign(new Error("missing"), { status: 404 });
  return value;
};
clerkClient.users.getUserList = async ({ emailAddress }) => {
  const data = [...identities.values()].filter(i => i.emailAddresses.some(e => emailAddress.includes(e.emailAddress)));
  return { data, totalCount: data.length };
};
clerkClient.users.deleteUser = async id => {
  await deleteHook?.(id);
  identities.delete(id);
};
clerkClient.invitations.getInvitationList = async () => ({ data: [], totalCount: 0 });
async function identity() {
  const id = `user_latency_${randomUUID()}`;
  const email = `latency-${randomUUID()}@example.com`;
  identities.set(id, {
    id, firstName: "Latency", lastName: "Fixture", primaryEmailAddressId: "primary",
    emailAddresses: [{ id: "primary", emailAddress: email, verification: { status: "verified" } }],
  });
  records.push(email);
  return { id, email };
}
async function grant(i, extra = {}) {
  const [row] = await db.insert(table).values({
    email: i.email, name: "Latency fixture", role: "viewer", status: "active",
    clerkUserId: i.id, clerkRealm: "development", ...extra,
  }).returning();
  return row;
}
async function row(i) {
  return (await db.select().from(table).where(eq(table.email, i.email)))[0];
}
async function resolve(i) {
  const res = { locals: {}, setHeader() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
  await requireIdentity({ auth: { userId: i.id }, get() {} }, res, () => { res.next = true; });
  return res;
}
async function approve(actor, id, body) {
  const route = accessRouter.stack.find(layer => layer.route?.path === "/access/users/:id" && layer.route.methods.patch).route;
  const res = { locals: { accessUser: actor }, status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
  await route.stack.at(-1).handle({ params: { id: String(id) }, body, log: { warn() {} } }, res);
  return res;
}
async function promptly(promise) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("Unrelated account was blocked")), 2_000);
    })]);
  } finally { clearTimeout(timer); }
}
try {
  const actorIdentity = await identity();
  const actor = await grant(actorIdentity, { role: "admin" });

  // A stalled verification cannot block another identity or email.
  const a = await identity(), b = await identity();
  const entered = gate(), release = gate();
  getHook = async id => { if (id === a.id) { entered.open(); await release.promise; } };
  const pending = resolve(a);
  await entered.promise;
  const followers = [resolve(a), resolve(a)];
  try {
    assert.equal((await promptly(resolve(b))).locals.accessUser.status, "pending");
  } finally { release.open(); }
  await pending;
  await Promise.all(followers);
  assert.equal(calls.get(a.id), 1, "Queued bind requests re-read the grant before provider lookup");
  getHook = undefined;

  // Different provider identities cannot both claim one canonical-email grant.
  const claimantA = await identity(), claimantB = await identity();
  identities.get(claimantB.id).emailAddresses[0].emailAddress = ` ${claimantA.email.toUpperCase()} `;
  const claims = await Promise.all([resolve(claimantA), resolve(claimantB)]);
  assert.equal(claims.filter(r => r.next).length, 1);
  assert.equal(claims.find(r => !r.next).body.code, "access_denied");
  assert.ok([claimantA.id, claimantB.id].includes((await row(claimantA)).clerkUserId));

  // Pause deletion inside the provider; same-identity resolution queues, while
  // unrelated registration and an administrator update can still finish.
  const target = await identity(), other = await identity();
  const targetRow = await grant(target), otherRow = await grant(other);
  const deleting = gate(), finishDelete = gate();
  deleteHook = async id => { if (id === target.id) { deleting.open(); await finishDelete.promise; } };
  const deletion = remove(targetRow.id, actor);
  await deleting.promise;
  await db.update(table).set({ clerkUserId: null }).where(eq(table.id, targetRow.id));
  const stale = resolve(target);
  const queuedApproval = approve(actor, targetRow.id, { enabled: true, role: "viewer" });
  try {
    assert.equal((await promptly(approve(actor, otherRow.id, { enabled: false }))).body.status, "disabled");
    assert.equal((await promptly(resolve(await identity()))).locals.accessUser.status, "pending");
  } finally { finishDelete.open(); }
  assert.equal((await deletion).kind, "deleted");
  assert.equal((await queuedApproval).code, 404, "Queued approval cannot reactivate a deleted grant");
  assert.equal((await stale).code, 401, "A queued stale session cannot recreate a deleted grant");
  assert.equal(await row(target), undefined);
  deleteHook = undefined;

  // A JIT verification begun first must not restore a grant after deletion.
  const racing = await identity();
  const racingRow = await grant(racing, { clerkUserId: null });
  const verifying = gate(), finishVerify = gate();
  getHook = async id => { if (id === racing.id) { verifying.open(); await finishVerify.promise; } };
  const jit = resolve(racing);
  await verifying.promise;
  const racingDelete = remove(racingRow.id, actor);
  // Staging uses the email lock and commits denial even while lookup is slow.
  for (let n = 0; (await row(racing))?.status !== "deleted"; n++) {
    assert.ok(n < 100, "Deletion staged promptly");
    await delay(20);
  }
  finishVerify.open();
  const jitResult = await jit;
  assert.equal(jitResult.locals.accessUser?.status, "deleted");
  assert.equal((await racingDelete).kind, "deleted");
  assert.equal((await resolve(racing)).code, 401);
  getHook = undefined;

  // Copied-realm IDs resolve by email; changed-primary-email links protect
  // other grants and the acting administrator.
  const copied = await identity();
  const copiedRow = await grant(copied, { clerkRealm: "production", clerkUserId: "foreign-copy-id" });
  assert.equal((await remove(copiedRow.id, actor)).kind, "deleted");
  assert.ok(!identities.has(copied.id));
  const protectedIdentity = await identity(), linked = await identity();
  const protectedRow = await grant(protectedIdentity);
  await grant(linked);
  identities.get(protectedIdentity.id).emailAddresses[0].emailAddress = linked.email;
  assert.equal((await remove(protectedRow.id, actor)).kind, "protected");
  assert.equal((await row(protectedIdentity)).status, "active");
  assert.ok(identities.has(protectedIdentity.id));
  const owner = await identity();
  const ownerRow = await grant(owner, { isOwner: true, role: "admin" });
  assert.equal((await remove(ownerRow.id, actor)).kind, "protected");
  assert.equal((await remove(actor.id, actor)).kind, "protected");

  // Failure/timeout leaves committed denial, with a working retry.
  const failing = await identity();
  const failingRow = await grant(failing);
  deleteHook = async () => { throw new Error("provider unavailable"); };
  await assert.rejects(remove(failingRow.id, actor), /provider unavailable/);
  assert.equal((await row(failing)).status, "deleted");
  deleteHook = async () => new Promise(() => {});
  const start = Date.now();
  await assert.rejects(remove(failingRow.id, actor), AccessBusyError);
  assert.ok(Date.now() - start < 7_000, "Provider wait is bounded");
  assert.equal((await row(failing)).status, "deleted");
  deleteHook = undefined;
  assert.equal((await remove(failingRow.id, actor)).kind, "deleted");

  // Lock contention is bounded and does not park a transaction in the pool.
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const key = identityKey("held-lock");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 884823))", [key]);
    const waiting = coordinateAccess([key], () => { throw new Error("Lock must not be acquired"); });
    await delay(150);
    assert.equal(pool.waitingCount, 0);
    await assert.rejects(waiting, AccessBusyError);
  } finally { await client.query("ROLLBACK"); client.release(); }
  console.log("PASS: independent principals, queued-bind lookup reuse, both deletion/JIT race directions, copied realms, linked identity/owner/self protection, bounded provider/lock waits, denied failure state and successful retry.");
} finally {
  await pool.query("DELETE FROM access_users WHERE email = ANY($1::text[])", [records]);
  await pool.end();
}
