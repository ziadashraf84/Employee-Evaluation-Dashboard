import { Router, type IRouter } from "express";
import { clerkClient } from "@clerk/express";
import { eq, ne, desc, sql } from "drizzle-orm";
import { db, accessUsersTable } from "@workspace/db";
import {
  GetCurrentAccessResponse, ListAccessUsersResponse,
  UpdateAccessUserBody, UpdateAccessUserParams, UpdateAccessUserResponse,
  DeleteAccessUserParams,
} from "@workspace/api-zod";
import { currentAccessUser, requirePermission, identityRealm } from "../middlewares/access";
import { permissionsFor } from "../lib/access-policy";

const router: IRouter = Router();
router.get("/access/me", (_req, res): void => {
  const user = currentAccessUser(res);
  res.json(GetCurrentAccessResponse.parse({ user, permissions: permissionsFor(user.role) }));
});
router.use("/access/users", requirePermission("manageUsers"));
router.get("/access/users", async (_req, res): Promise<void> => {
  const users = await db.select().from(accessUsersTable).where(ne(accessUsersTable.status, "deleted"))
    .orderBy(desc(accessUsersTable.isOwner), sql`case when ${accessUsersTable.status} = 'pending' then 0 else 1 end`, accessUsersTable.createdAt);
  res.json(ListAccessUsersResponse.parse(users));
});
router.post("/access/users", (_req, res): void => {
  res.status(410).json({ error: "Invitations are no longer used. Users create and verify their accounts, then an administrator approves them and assigns a role." });
});
router.delete("/access/users/:id", async (req, res): Promise<void> => {
  const params = DeleteAccessUserParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid user ID." }); return; }
  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(884823)`);
    const [user] = await tx.select().from(accessUsersTable).where(eq(accessUsersTable.id, params.data.id));
    if (!user || user.status === "deleted") return { kind: "missing" as const };
    if (user.isOwner || user.id === currentAccessUser(res).id) return { kind: "protected" as const };
    // Keep a hidden removal marker so open registration/session polling cannot
    // silently recreate a removed user's request or restore their privileges.
    await tx.update(accessUsersTable).set({ status: "deleted", updatedAt: new Date().toISOString() }).where(eq(accessUsersTable.id, user.id));
    return { kind: "deleted" as const, user };
  });
  if (result.kind === "missing") { res.status(404).json({ error: "User not found." }); return; }
  if (result.kind === "protected") {
    res.status(409).json({ error: "The owner and your own account cannot be deleted." }); return;
  }
  if (result.user.clerkInvitationId) {
    try { await clerkClient.invitations.revokeInvitation(result.user.clerkInvitationId); }
    catch { req.log.warn("The invitation could not be revoked; the user no longer has workspace access"); }
  }
  res.sendStatus(204);
});
router.patch("/access/users/:id", async (req, res): Promise<void> => {
  const params = UpdateAccessUserParams.safeParse(req.params);
  const parsed = UpdateAccessUserBody.safeParse(req.body);
  if (!params.success || !parsed.success || (parsed.data.role === undefined && parsed.data.enabled === undefined)) {
    res.status(400).json({ error: "Choose a role or access status." }); return;
  }
  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(884823)`);
    const [previous] = await tx.select().from(accessUsersTable).where(eq(accessUsersTable.id, params.data.id));
    if (!previous || previous.status === "deleted") return { kind: "missing" as const };
    if (previous.isOwner || previous.id === currentAccessUser(res).id) return { kind: "protected" as const };
    if (parsed.data.enabled === true && (!previous.clerkUserId || previous.clerkRealm !== identityRealm || previous.status === "invited")) {
      return { kind: "unregistered" as const };
    }
    if (parsed.data.enabled === true && !parsed.data.role) return { kind: "role_required" as const };
    const [user] = await tx.update(accessUsersTable).set({
      ...(parsed.data.role ? { role: parsed.data.role } : {}),
      ...(parsed.data.enabled === undefined ? {} : { status: parsed.data.enabled ? "active" as const : "disabled" as const }),
      updatedAt: new Date().toISOString(),
    }).where(eq(accessUsersTable.id, previous.id)).returning();
    return { kind: "updated" as const, user };
  });
  if (result.kind === "missing") { res.status(404).json({ error: "User not found." }); return; }
  if (result.kind === "protected") { res.status(409).json({ error: "The owner's access and your own access cannot be changed here." }); return; }
  if (result.kind === "unregistered") { res.status(409).json({ error: "This user must register and verify their email in this environment before approval." }); return; }
  if (result.kind === "role_required") { res.status(400).json({ error: "Choose a role when approving or re-enabling a user." }); return; }
  if (result.user.status === "disabled" && result.user.clerkInvitationId) {
    try { await clerkClient.invitations.revokeInvitation(result.user.clerkInvitationId); }
    catch { req.log.warn("The pending invitation could not be revoked; app access is already disabled"); }
  }
  res.json(UpdateAccessUserResponse.parse(result.user));
});
router.post("/access/users/:id/resend", (_req, res): void => {
  res.status(410).json({ error: "Invitations are no longer used. Ask the user to register and verify their email, then approve their account." });
});
export default router;
