import { Router, type IRouter } from "express";
import { RequestAccessResponse } from "@workspace/api-zod";
import { currentAccessUser } from "../middlewares/access";

const router: IRouter = Router();
router.post("/access/request", async (_req, res): Promise<void> => {
  const user = currentAccessUser(res);
  if (user.status === "disabled") {
    res.status(403).json({ error: "Only the administrator can re-enable a disabled account.", code: "access_disabled" }); return;
  }
  if (user.status === "deleted") {
    res.status(403).json({ error: "The administrator must finish deleting this account. It cannot request access again.", code: "access_removed" }); return;
  }
  res.status(202).json(RequestAccessResponse.parse({
    status: user.status === "active" ? "active" : "pending",
    message: user.status === "active" ? "Your account is already approved." : "Your request is awaiting administrator approval. You have no access to workspace data yet.",
  }));
});
export default router;
