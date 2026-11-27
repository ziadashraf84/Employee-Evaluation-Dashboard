import type { Request } from "express";
import { clerkClient } from "@clerk/express";
import { eq } from "drizzle-orm";
import { db, accessUsersTable, type AccessUserRow } from "@workspace/db";
import { getClerkProxyHost } from "../middlewares/clerkProxyMiddleware";

export async function deliverAccessInvitation(req: Request, user: AccessUserRow) {
  const existing = await clerkClient.users.getUserList({ emailAddress: [user.email], limit: 1 });
  if (existing.data.length) {
    return {
      user, delivery: "existing_account" as const,
      message: "Access is granted. This email already has a sign-in account; ask the user to sign in with it. No new invitation email was sent.",
    };
  }
  const host = getClerkProxyHost(req);
  if (!host || !/^[a-zA-Z0-9.:[\]-]+$/.test(host)) throw new Error("Cannot resolve the invitation return URL.");
  if (user.clerkInvitationId) {
    try { await clerkClient.invitations.revokeInvitation(user.clerkInvitationId); }
    catch { /* An expired/revoked invite can safely be replaced; DB access remains authoritative. */ }
  }
  const invitation = await clerkClient.invitations.createInvitation({
    emailAddress: user.email,
    redirectUrl: `https://${host}/sign-up`,
    ignoreExisting: true,
    notify: true,
  });
  await db.update(accessUsersTable).set({
    clerkInvitationId: invitation.id, updatedAt: new Date().toISOString(),
  }).where(eq(accessUsersTable.id, user.id));
  return { user, delivery: "email_sent" as const, message: "An invitation email was sent. The user must sign in with the invited email address." };
}
