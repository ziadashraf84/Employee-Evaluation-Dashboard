import { Router, type IRouter } from "express";
import { clerkClient } from "@clerk/express";
import { and, eq } from "drizzle-orm";
import { db, accessUsersTable } from "@workspace/db";
import { RequestAccessResponse } from "@workspace/api-zod";
import { currentAccessUser } from "../middlewares/access";

const router: IRouter = Router();
router.post("/access/request", async (_req, res): Promise<void> => {
  let user = currentAccessUser(res);
  if (user.status === "disabled") {
    res.status(403).json({ error: "Only the administrator can re-enable a disabled account.", code: "access_disabled" }); return;
  }
  if (user.status === "deleted") {
    // Removal must survive automatic session polling. Reapplication is explicit,
    // and still requires administrator approval and a freshly chosen role.
    const identity = await clerkClient.users.getUser(user.clerkUserId!);
    const primary = identity.emailAddresses.find(e => e.id === identity.primaryEmailAddressId);
    if (!primary || primary.verification?.status !== "verified" || primary.emailAddress.trim().toLowerCase() !== user.email) {
      res.status(403).json({ error: "Verify your registered email before requesting access.", code: "email_unverified" }); return;
    }
    const [updated] = await db.update(accessUsersTable).set({
      status: "pending", role: "viewer", updatedAt: new Date().toISOString(),
    }).where(and(eq(accessUsersTable.id, user.id), eq(accessUsersTable.status, "deleted"))).returning();
    if (!updated) {
      res.status(409).json({ error: "Your access status changed. Refresh before trying again." }); return;
    }
    user = updated;
  }
  res.status(202).json(RequestAccessResponse.parse({
    status: user.status === "active" ? "active" : "pending",
    message: user.status === "active" ? "Your account is already approved." : "Your request is awaiting administrator approval. You have no access to workspace data yet.",
  }));
});
export default router;
