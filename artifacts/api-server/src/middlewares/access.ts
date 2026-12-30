import type { RequestHandler, Response } from "express";
import { clerkClient, getAuth } from "@clerk/express";
import { and, eq } from "drizzle-orm";
import { db, accessUsersTable, type AccessUserRow } from "@workspace/db";
import { getClerkProxyHost } from "./clerkProxyMiddleware";
import { permissionsFor, type Permission } from "../lib/access-policy";
import { isClerkNotFound } from "../lib/clerk-errors";
import { coordinateAccess, emailKey, identityKey, identityRealm } from "../lib/access-coordination";
import { verifyToken } from "@clerk/backend";

export const currentAccessUser = (res: Response) => res.locals.accessUser as AccessUserRow;
export { identityRealm };

// Verifying identity is deliberately separate from approving workspace access.
export const requireIdentity: RequestHandler = async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store, private");
  const auth = getAuth(req);
    if (!auth.userId) {
    const authorization = req.get("authorization") ?? "";

    if (authorization.startsWith("Bearer ")) {
      try {
        const token = authorization.slice(7).trim();
        console.log("JWT_TOKEN_FORMAT:", {
  length: token.length,
  containsEllipsis: token.includes("…"),
  containsNonAscii: [...token].some(
    (char) => char.charCodeAt(0) > 127
  ),
  segments: token.split(".").length,
});
const secretKey = process.env.CLERK_SECRET_KEY ?? "";

console.log("CLERK_SECRET_KEY_FORMAT:", {
  present: Boolean(secretKey),
  length: secretKey.length,
  containsEllipsis: secretKey.includes("…"),
  containsNonAscii: [...secretKey].some(
    (char) => char.charCodeAt(0) > 127
  ),
  hasWhitespace: secretKey !== secretKey.trim(),
});
        await verifyToken(token, {
          secretKey: process.env.CLERK_SECRET_KEY,
          authorizedParties: ["https://app.velodash.ai"],
        });

        console.log("JWT_SIGNATURE_CHECK: SUCCESS");

      } catch (error) {
        console.error("JWT_SIGNATURE_CHECK: FAILED", {
  name: error instanceof Error ? error.name : "Unknown",
  message: error instanceof Error ? error.message : "Unknown",
  reason:
    error && typeof error === "object" && "reason" in error
      ? String(error.reason)
      : undefined,
});
      }
    }
  }
  if (!auth.userId) {
  try {
    const response = await fetch("https://api.clerk.com", {
      signal: AbortSignal.timeout(10000),
    });

    console.log("CLERK_NETWORK_TEST:", {
      reachable: true,
      status: response.status,
    });
  } catch (error) {
    console.error("CLERK_NETWORK_TEST:", {
      reachable: false,
      errorName: error instanceof Error ? error.name : "Unknown",
      errorCode:
        error instanceof Error && "cause" in error
          ? (error.cause as { code?: string })?.code
          : undefined,
    });
  }
}
  if (!auth.userId) {
  try {
   const requestUrl = new URL(
  req.originalUrl,
  `${req.protocol}://${req.get("host")}`
);

const diagnosticRequest = new Request(requestUrl, {
  method: req.method,
  headers: new Headers(req.headers as Record<string, string>),
});

const diagnostic = await clerkClient.authenticateRequest(
  diagnosticRequest,
  {
    secretKey: process.env.CLERK_SECRET_KEY,
    publishableKey: process.env.CLERK_PUBLISHABLE_KEY,
  }
);

    console.log("Clerk verification result:", {
      status: diagnostic.status,
      reason: diagnostic.reason,
      message: diagnostic.message,
    });
  } catch (error) {
    console.error("Clerk verification diagnostic failed:", {
      name: error instanceof Error ? error.name : "Unknown",
    });
  }
}
console.log("Clerk auth object keys:", Object.keys(auth));
console.log("Clerk authentication reason:", {
  isAuthenticated: auth.isAuthenticated,
  reason: "reason" in auth ? auth.reason : undefined,
  message: "message" in auth ? auth.message : undefined,
  userIdPresent: Boolean(auth.userId),
  sessionIdPresent: Boolean(auth.sessionId),
  requestHost: req.get("host"),
  forwardedHost: req.get("x-forwarded-host"),
  hasAuthorization: Boolean(req.get("authorization")),
});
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
  const [initial] = await db.select().from(accessUsersTable).where(and(
    eq(accessUsersTable.clerkUserId, auth.userId), eq(accessUsersTable.clerkRealm, identityRealm),
  ));
  let user: AccessUserRow | undefined = initial;
  if (!user || user.status === "invited") {
    const userId = auth.userId;
    const resolved = await coordinateAccess([identityKey(userId)], async (tx, guard) => {
      // A queued request may already have been bound. Read fresh permissions,
      // not a cached decision, and avoid another provider call in that case.
      const [current] = await tx.select().from(accessUsersTable).where(and(
        eq(accessUsersTable.clerkUserId, userId), eq(accessUsersTable.clerkRealm, identityRealm),
      ));
      if (current && current.status !== "invited") return { kind: "user" as const, user: current };
      // Verify inside the same lock as deletion. A cached session/JWT must not
      // recreate a deleted identity using a provider lookup made before delete.
      let identity: Awaited<ReturnType<typeof clerkClient.users.getUser>>;
      try { identity = await guard.provider(() => clerkClient.users.getUser(userId)); }
      catch (error) {
        if (isClerkNotFound(error)) return { kind: "missing" as const };
        throw error;
      }
      const primary = identity.emailAddresses.find(e => e.id === identity.primaryEmailAddressId);
      if (!primary || primary.verification?.status !== "verified") return { kind: "unverified" as const };
      const email = primary.emailAddress.trim().toLowerCase();
      await guard.lock([emailKey(email)]);
      const [existing] = await tx.select().from(accessUsersTable).where(eq(accessUsersTable.email, email));
      if (!existing) {
        const name = [identity.firstName, identity.lastName].filter(Boolean).join(" ").trim() || identity.username || email.split("@")[0];
        const [created] = await tx.insert(accessUsersTable).values({
          email, name: name.slice(0, 120), clerkUserId: auth.userId,
          clerkRealm: identityRealm, role: "viewer", status: "pending",
        }).returning();
        return { kind: "user" as const, user: created };
      }
      if (existing.clerkRealm === identityRealm && existing.clerkUserId && existing.clerkUserId !== auth.userId) return { kind: "conflict" as const };
      // Preserve approved/disabled/removed states across environments. Only the
      // server-reserved owner can activate automatically after verified sign-in.
      const status = existing.status === "invited" ? (existing.isOwner ? "active" : "pending") : existing.status;
      const [bound] = await tx.update(accessUsersTable).set({
        clerkUserId: auth.userId, clerkRealm: identityRealm, status,
        updatedAt: new Date().toISOString(),
      }).where(eq(accessUsersTable.id, existing.id)).returning();
      return { kind: "user" as const, user: bound };
    });
    if (resolved.kind === "missing") {
      res.status(401).json({ error: "This sign-in account no longer exists. Sign out before creating a new account.", code: "identity_removed" }); return;
    }
    if (resolved.kind === "unverified") {
      res.status(403).json({ error: "Verify your sign-in email before accessing this workspace.", code: "email_unverified" }); return;
    }
    if (resolved.kind === "conflict") {
      res.status(403).json({ error: "This email is already linked to a different account. Contact the administrator.", code: "access_denied" }); return;
    }
    user = resolved.user;
  }
  res.locals.accessUser = user;
  next();
};

export const requireAccess: RequestHandler = (_req, res, next) => {
  const user = currentAccessUser(res);
  if (user?.status === "pending" || user?.status === "invited") {
    res.status(403).json({ error: "Your account is awaiting administrator approval and role assignment.", code: "pending_approval" }); return;
  }
  if (user?.status === "disabled") {
    res.status(403).json({ error: "Your access has been disabled by the administrator.", code: "access_disabled" }); return;
  }
  if (user?.status === "deleted") {
    res.status(403).json({ error: "Your account is pending permanent deletion. Only the administrator can complete it.", code: "access_removed" }); return;
  }
  if (!user || user.status !== "active" || !permissionsFor(user.role).viewReports) {
    res.status(403).json({ error: "Access is not approved for this account.", code: "access_denied" }); return;
  }
  next();
};

export function requirePermission(permission: Permission): RequestHandler {
  return (_req, res, next) => {
    const user = currentAccessUser(res);
    if (!user || user.status !== "active" || !permissionsFor(user.role)[permission]) {
      res.status(403).json({ error: "Your role does not permit this action.", code: "permission_denied" }); return;
    }
    next();
  };
}
