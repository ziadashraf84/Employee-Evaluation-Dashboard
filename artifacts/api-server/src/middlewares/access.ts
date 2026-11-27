import type { RequestHandler, Response } from "express";
import { clerkClient, getAuth } from "@clerk/express";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db, accessUsersTable, type AccessUserRow } from "@workspace/db";
import { getClerkProxyHost } from "./clerkProxyMiddleware";
import { permissionsFor, type Permission } from "../lib/access-policy";

export const currentAccessUser = (res: Response) => res.locals.accessUser as AccessUserRow;
const identityRealm = process.env.NODE_ENV === "production" ? "production" : "development";

export const requireAccess: RequestHandler = async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store, private");
  const auth = getAuth(req);
  if (!auth.userId) {
    res.status(401).json({ error: "Sign in to access this private workspace." }); return;
  }
  // Do not allow credentialed cross-origin calls to read or mutate private data.
  const origin = req.get("origin");
  if (origin) {
    let originHost: string;
    try { originHost = new URL(origin).host; } catch {
      res.status(403).json({ error: "Invalid request origin." }); return;
    }
    if (originHost !== getClerkProxyHost(req)) {
      res.status(403).json({ error: "Cross-origin access is not allowed." }); return;
    }
  }
  let [user] = await db.select().from(accessUsersTable).where(and(
    eq(accessUsersTable.clerkUserId, auth.userId), eq(accessUsersTable.clerkRealm, identityRealm),
  ));
  if (!user) {
    // Clerk verifies the session. Fetch the account server-side instead of
    // trusting email, role or identity passed in a request body or browser cache.
    const identity = await clerkClient.users.getUser(auth.userId);
    const primary = identity.emailAddresses.find(e => e.id === identity.primaryEmailAddressId);
    if (!primary || primary.verification?.status !== "verified") {
      res.status(403).json({ error: "Verify your sign-in email before accessing this workspace.", code: "email_unverified" }); return;
    }
    const email = primary.emailAddress.trim().toLowerCase();
    const [invited] = await db.select().from(accessUsersTable).where(eq(accessUsersTable.email, email));
    if (!invited || invited.status === "disabled" ||
      (invited.clerkRealm === identityRealm && invited.clerkUserId && invited.clerkUserId !== auth.userId)) {
      res.status(403).json({ error: "Access is not approved for this account. Contact the workspace administrator.", code: "access_denied" }); return;
    }
    const [claimed] = await db.update(accessUsersTable).set({
      clerkUserId: auth.userId, clerkRealm: identityRealm, status: "active", updatedAt: new Date().toISOString(),
    }).where(and(
      eq(accessUsersTable.id, invited.id),
      inArray(accessUsersTable.status, ["invited", "active"]),
      // A copied development grant does not establish a production identity.
      // Bind it in the new realm only after verifying the approved email there.
      invited.clerkRealm === identityRealm
        ? isNull(accessUsersTable.clerkUserId)
        : eq(accessUsersTable.clerkRealm, invited.clerkRealm),
    )).returning();
    if (claimed) user = claimed;
    else [user] = await db.select().from(accessUsersTable).where(and(
      eq(accessUsersTable.clerkUserId, auth.userId), eq(accessUsersTable.clerkRealm, identityRealm),
    ));
  }
  if (!user || user.status !== "active" || !permissionsFor(user.role).viewReports) {
    res.status(403).json({ error: "Your workspace access is disabled or not approved. Contact the administrator.", code: "access_denied" }); return;
  }
  res.locals.accessUser = user;
  next();
};

export function requirePermission(permission: Permission): RequestHandler {
  return (_req, res, next) => {
    const user = currentAccessUser(res);
    if (!user || !permissionsFor(user.role)[permission]) {
      res.status(403).json({ error: "Your role does not permit this action.", code: "permission_denied" }); return;
    }
    next();
  };
}
