import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { clerkMiddleware } from "@clerk/express";
import { CLERK_PROXY_PATH, clerkProxyMiddleware } from "./middlewares/clerkProxyMiddleware";
import { AccessBusyError } from "./lib/access-coordination";

const app: Express = express();
// Temporary Clerk API connectivity test
if (process.env.NODE_ENV === "production") {
  console.log("Clerk connectivity test started");
 
  fetch("https://api.clerk.com", {
    signal: AbortSignal.timeout(10000),
  })
    .then((response) => {
      console.log("Clerk API connectivity SUCCESS:", {
        status: response.status,
      });
    })
    .catch((error) => {
      console.error("Clerk API connectivity FAILED:", {
        name: error?.name,
        code: error?.cause?.code ?? "unknown",
      });
    });
}
app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());
app.use(cors({ credentials: true, origin: true }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(
  clerkMiddleware({
    publishableKey: process.env.CLERK_PUBLISHABLE_KEY,
    secretKey: process.env.CLERK_SECRET_KEY,
    debug: true,
  }),
);
app.use("/api", router);
app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof AccessBusyError) {
    req.log.warn("Account coordination or identity provider timed out");
    res.setHeader("Retry-After", "2");
    res.status(503).json({ error: err.message }); return;
  }
  req.log.error({ err }, "Request failed");
  res.status(500).json({ error: "Unable to save or load data. Please try again." });
});

export default app;
