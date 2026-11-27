import { Router, type IRouter } from "express";
import healthRouter from "./health";
import performanceRouter from "./performance";
import accessRouter from "./access";
import { requireAccess } from "../middlewares/access";

const router: IRouter = Router();

router.use(healthRouter);
router.use(requireAccess);
router.use(accessRouter);
router.use(performanceRouter);

export default router;
