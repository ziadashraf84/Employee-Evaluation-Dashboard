import { clerkClient } from "@clerk/express";
import { and, eq, ne, or } from "drizzle-orm";
import { db, accessUsersTable, type AccessUserRow } from "@workspace/db";
import { coordinateAccess, emailKey, identityKey, identityRealm } from "./access-coordination";
import { isClerkNotFound } from "./clerk-errors";

// First commit a denied state. If Clerk is unavailable or the final DB commit
// fails, the admin sees "Deletion incomplete" and can retry, never false success.
export async function permanentlyDeleteAccessUser(id: number, actor: AccessUserRow) {
  const [snapshot] = await db.select().from(accessUsersTable).where(eq(accessUsersTable.id, id));
  if (!snapshot) return { kind: "missing" as const };
  const staged = await coordinateAccess([emailKey(snapshot.email)], async (tx, guard) => {
    const [user] = await tx.select().from(accessUsersTable).where(eq(accessUsersTable.id, id));
    if (!user) return { kind: "missing" as const };
    await guard.lock([emailKey(user.email)]);
    if (user.isOwner || user.id === actor.id) return { kind: "protected" as const };
    await tx.update(accessUsersTable).set({
      status: "deleted", updatedAt: new Date().toISOString(),
    }).where(eq(accessUsersTable.id, id));
    return { kind: "staged" as const, user };
  });
  if (staged.kind !== "staged") return staged;

  const keys = [emailKey(staged.user.email)];
  if (staged.user.clerkUserId && staged.user.clerkRealm === identityRealm) keys.push(identityKey(staged.user.clerkUserId));
  return coordinateAccess(keys, async (tx, guard) => {
    // Serialize identity creation with deletion so a stale signed-in browser
    // cannot recreate its grant between Clerk deletion and DB deletion.
    const [user] = await tx.select().from(accessUsersTable).where(eq(accessUsersTable.id, id));
    if (!user) return { kind: "missing" as const };
    await guard.lock([
      emailKey(user.email),
      ...(user.clerkUserId && user.clerkRealm === identityRealm ? [identityKey(user.clerkUserId)] : []),
    ]);
    if (user.isOwner || user.id === actor.id) return { kind: "protected" as const };
    let identity: Awaited<ReturnType<typeof clerkClient.users.getUser>> | undefined;
    if (user.clerkUserId && user.clerkRealm === identityRealm) {
      try { identity = await guard.provider(() => clerkClient.users.getUser(user.clerkUserId!)); }
      catch (error) { if (!isClerkNotFound(error)) throw error; }
    }
    if (!identity) {
      // Legacy/unbound records and copied grants must resolve in THIS Clerk
      // environment, never delete a development ID from the production tenant.
      const found = await guard.provider(() => clerkClient.users.getUserList({ emailAddress: [user.email], limit: 2 }));
      if (found.totalCount > 1) throw new Error("Ambiguous sign-in identity");
      identity = found.data[0];
    }
    if (identity) {
      const primary = identity.emailAddresses.find(e => e.id === identity.primaryEmailAddressId)?.emailAddress.trim().toLowerCase();
      // Copied/unbound grants may discover a new identity or primary email.
      // Expand coordination and re-verify before making any destructive call.
      await guard.lock([identityKey(identity.id), ...(primary ? [emailKey(primary)] : [])]);
      const [otherGrant] = await tx.select({ id: accessUsersTable.id }).from(accessUsersTable).where(and(
        ne(accessUsersTable.id, id),
        or(
          and(eq(accessUsersTable.clerkRealm, identityRealm), eq(accessUsersTable.clerkUserId, identity.id)),
          ...(primary ? [eq(accessUsersTable.email, primary)] : []),
        ),
      )).limit(1);
      if (identity.id === actor.clerkUserId || otherGrant) {
        await tx.update(accessUsersTable).set({
          status: staged.user.status, updatedAt: new Date().toISOString(),
        }).where(eq(accessUsersTable.id, id));
        return { kind: "protected" as const };
      }
    }
    if (user.clerkInvitationId) {
      // Old invitations may already be accepted/revoked or belong to another
      // realm. Revoke only invitations still pending for this exact email.
      const invitationIds: string[] = [];
      let offset = 0;
      for (;;) {
        const page = await guard.provider(() => clerkClient.invitations.getInvitationList({ query: user.email, status: "pending", limit: 100, offset }));
        invitationIds.push(...page.data.filter(i => i.emailAddress.trim().toLowerCase() === user.email).map(i => i.id));
        offset += page.data.length;
        if (!page.data.length || offset >= page.totalCount) break;
      }
      for (const invitationId of invitationIds) {
        try { await guard.provider(() => clerkClient.invitations.revokeInvitation(invitationId)); }
        catch (error) { if (!isClerkNotFound(error)) throw error; }
      }
    }
    if (identity) {
      try { await guard.provider(() => clerkClient.users.deleteUser(identity!.id)); }
      catch (error) { if (!isClerkNotFound(error)) throw error; }
    }
    // Identity and its sessions are now gone. Do not retain user profile rows,
    // email reservations or permanent tombstones after successful deletion.
    await tx.delete(accessUsersTable).where(eq(accessUsersTable.id, id));
    return { kind: "deleted" as const };
  });
}
