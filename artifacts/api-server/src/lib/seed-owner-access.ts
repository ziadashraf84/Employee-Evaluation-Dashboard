import { eq } from "drizzle-orm";
import { db, accessUsersTable } from "@workspace/db";
import { logger } from "./logger";
import { coordinateAccess, emailKey, ownerBootstrapKey } from "./access-coordination";

/**
 * Runs in BOTH environments, never copies Clerk IDs between them.
 * Reserves access for the owner-configured email; only a Clerk-verified primary
 * email can claim it. This does not mark anyone's email verified or set a password.
 * Once an owner is established, reruns never restore or change privileges.
 */
export async function seedOwnerAccess() {
  const email = process.env.APP_OWNER_EMAIL?.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("APP_OWNER_EMAIL must contain the owner's verified sign-in email.");
  }
  await coordinateAccess([ownerBootstrapKey, emailKey(email)], async (tx) => {
    const [owner] = await tx.select().from(accessUsersTable).where(eq(accessUsersTable.isOwner, true));
    if (owner) return;
    await tx.insert(accessUsersTable).values({
      email, name: "Workspace owner", role: "admin", isOwner: true, status: "invited",
      clerkRealm: process.env.NODE_ENV === "production" ? "production" : "development",
    }).onConflictDoUpdate({
      target: accessUsersTable.email,
      set: { role: "admin", isOwner: true, updatedAt: new Date().toISOString() },
    });
    logger.info("Owner access reserved; verified sign-in is required to activate it");
  });
}
