import { Router, type IRouter } from "express";
import healthRouter from "./health";
import performanceRouter from "./performance";
import accessRouter from "./access";
import { requireAccess, requireIdentity } from "../middlewares/access";
import accessRequestRouter from "./access-request";
import schedulesRouter from "./schedules";

const router: IRouter = Router();

router.use(healthRouter);
router.use(requireIdentity);
router.use(accessRequestRouter);
router.use(requireAccess);
router.use(accessRouter);
router.use(performanceRouter);
router.use(schedulesRouter);

export default router;
