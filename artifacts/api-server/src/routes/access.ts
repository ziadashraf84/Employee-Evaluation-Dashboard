import { Router, type IRouter } from "express";
import { clerkClient } from "@clerk/express";
import { eq, desc, sql } from "drizzle-orm";
import { db, accessUsersTable } from "@workspace/db";
import {
  GetCurrentAccessResponse, ListAccessUsersResponse, InviteAccessUserBody,
  InviteAccessUserResponse, UpdateAccessUserBody, UpdateAccessUserParams,
  UpdateAccessUserResponse, ResendAccessInvitationParams, ResendAccessInvitationResponse,
  DeleteAccessUserParams,
} from "@workspace/api-zod";
import { currentAccessUser, requirePermission } from "../middlewares/access";
import { permissionsFor } from "../lib/access-policy";
import { deliverAccessInvitation } from "../lib/access-invitations";

const router: IRouter = Router();
router.get("/access/me", (_req, res): void => {
  const user = currentAccessUser(res);
  res.json(GetCurrentAccessResponse.parse({ user, permissions: permissionsFor(user.role) }));
});
router.use("/access/users", requirePermission("manageUsers"));
router.get("/access/users", async (_req, res): Promise<void> => {
  const users = await db.select().from(accessUsersTable).orderBy(desc(accessUsersTable.isOwner), accessUsersTable.id);
  res.json(ListAccessUsersResponse.parse(users));
});
router.post("/access/users", async (req, res): Promise<void> => {
  const parsed = InviteAccessUserBody.safeParse(req.body);
  if (!parsed.success || !parsed.data.name.trim()) {
    res.status(400).json({ error: "Enter a valid name, email and user role." }); return;
  }
  const email = parsed.data.email.trim().toLowerCase();
  const [user] = await db.insert(accessUsersTable).values({
    email, name: parsed.data.name.trim(), role: parsed.data.role, status: "invited",
  }).onConflictDoNothing({ target: accessUsersTable.email }).returning();
  if (!user) {
    res.status(409).json({ error: "This email is already in the access list. Change its role or re-enable it instead." }); return;
  }
  try {
    const result = await deliverAccessInvitation(req, user);
    res.status(201).json(InviteAccessUserResponse.parse(result));
  } catch {
    // Keep the grant visible as pending so the admin can resend rather than
    // silently pretending that delivery succeeded or issuing duplicate grants.
    req.log.warn("Access was reserved, but the invitation service could not deliver the email");
    res.status(502).json({ error: "The user is saved as pending, but the invitation email could not be sent. Use Resend invitation or ask the user to register with the invited email." });
  }
});
router.delete("/access/users/:id", async (req, res): Promise<void> => {
  const params = DeleteAccessUserParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid user ID." }); return; }
  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(884823)`);
    const [user] = await tx.select().from(accessUsersTable).where(eq(accessUsersTable.id, params.data.id));
    if (!user) return { kind: "missing" as const };
    if (user.isOwner || user.id === currentAccessUser(res).id) return { kind: "protected" as const };
    // Remove the workspace grant only. Employee records, evaluations and the
    // sign-in identity are independent and must not be destroyed.
    await tx.delete(accessUsersTable).where(eq(accessUsersTable.id, user.id));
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
    if (!previous) return { kind: "missing" as const };
    if (previous.isOwner || previous.id === currentAccessUser(res).id) return { kind: "protected" as const };
    const [user] = await tx.update(accessUsersTable).set({
      ...(parsed.data.role ? { role: parsed.data.role } : {}),
      ...(parsed.data.enabled === undefined ? {} : { status: parsed.data.enabled ? (previous.clerkUserId ? "active" as const : "invited" as const) : "disabled" as const }),
      updatedAt: new Date().toISOString(),
    }).where(eq(accessUsersTable.id, previous.id)).returning();
    return { kind: "updated" as const, user };
  });
  if (result.kind === "missing") { res.status(404).json({ error: "User not found." }); return; }
  if (result.kind === "protected") { res.status(409).json({ error: "The owner's access and your own access cannot be changed here." }); return; }
  if (result.user.status === "disabled" && result.user.clerkInvitationId) {
    try { await clerkClient.invitations.revokeInvitation(result.user.clerkInvitationId); }
    catch { req.log.warn("The pending invitation could not be revoked; app access is already disabled"); }
  }
  res.json(UpdateAccessUserResponse.parse(result.user));
});
router.post("/access/users/:id/resend", async (req, res): Promise<void> => {
  const params = ResendAccessInvitationParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid user ID." }); return; }
  const [user] = await db.select().from(accessUsersTable).where(eq(accessUsersTable.id, params.data.id));
  if (!user) { res.status(404).json({ error: "User not found." }); return; }
  if (user.isOwner || user.status !== "invited") {
    res.status(409).json({ error: "Only pending, enabled invitations can be resent." }); return;
  }
  try { res.json(ResendAccessInvitationResponse.parse(await deliverAccessInvitation(req, user))); }
  catch {
    req.log.warn("The invitation service could not resend the email");
    res.status(502).json({ error: "The invitation could not be sent. Access remains pending; retry or ask the user to register with the invited email." });
  }
});
export default router;
