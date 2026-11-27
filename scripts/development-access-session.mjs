// Test fixture only. Refuses live Clerk keys and never logs session credentials.
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
const requireApi = createRequire(new URL("../artifacts/api-server/package.json", import.meta.url));
const requireDb = createRequire(new URL("../lib/db/package.json", import.meta.url));

export async function createDevelopmentAccessSession(role = "admin", { register = true, reuseEmail } = {}) {
  if (process.env.NODE_ENV === "production" || !process.env.CLERK_SECRET_KEY?.startsWith("sk_test_")) {
    throw new Error("These tests require a development Clerk instance. Never run against production.");
  }
  const { clerkClient } = requireApi("@clerk/express");
  const { Pool } = requireDb("pg");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  if (reuseEmail && !/^ada-regression-[a-f0-9-]+@example\.com$/.test(reuseEmail)) throw new Error("Only synthetic fixture emails may be reused.");
  const email = reuseEmail || `ada-regression-${randomUUID()}@example.com`;
  let identity;
  async function cleanup() {
    try {
      if (identity) {
        // Revoke the identity first: otherwise a still-running browser poll can
        // recreate a pending request between DB cleanup and Clerk cleanup.
        try { await clerkClient.users.deleteUser(identity.id); }
        catch (error) { if (error.status !== 404) throw error; }
        finally { await pool.query("DELETE FROM access_users WHERE email=$1 AND clerk_user_id=$2 AND is_owner=false", [email, identity.id]); }
      }
    } finally { await pool.end(); }
  }
  try {
    identity = await clerkClient.users.createUser({
      emailAddress: [email], firstName: "Regression", lastName: "Fixture",
      skipPasswordRequirement: true,
    });
    if (register) {
      await pool.query(
        "INSERT INTO access_users(email,name,clerk_user_id,role,status) VALUES($1,'Regression Fixture',$2,$3,'active')",
        [email, identity.id, role],
      );
    }
    const session = await clerkClient.sessions.createSession({ userId: identity.id });
    const token = await clerkClient.sessions.getToken(session.id, undefined, 600);
    return {
      userId: identity.id,
      email,
      headers: { Authorization: `Bearer ${token.jwt}` },
      async browserTicket() {
        return (await clerkClient.signInTokens.createSignInToken({ userId: identity.id, expiresInSeconds: 120 })).token;
      },
      cleanup,
    };
  } catch (error) { await cleanup(); throw error; }
}
