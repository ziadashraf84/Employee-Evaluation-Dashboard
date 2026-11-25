import { Router, type IRouter } from "express";
import healthRouter from "./health";
import performanceRouter from "./performance";

const router: IRouter = Router();

router.use(healthRouter);
router.use(performanceRouter);

export default router;
