import cookieParser from "cookie-parser";
import express from "express";
import { authenticate } from "./auth";
import { errorHandler } from "./http";
import { authRouter } from "./routes/auth";
import { authorizationsRouter } from "./routes/authorizations";
import { auditRouter, dashboardRouter } from "./routes/dashboard";
import { facilitiesRouter } from "./routes/facilities";
import { enforcementRouter, findingsRouter, inspectionsRouter } from "./routes/inspections";
import { sourcesRouter } from "./routes/sources";
import { usersRouter } from "./routes/users";

export function createApp() {
  const app = express();
  app.set("trust proxy", "loopback");
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());
  app.use(authenticate);

  app.get("/api/health", (_req, res) => res.json({ ok: true }));
  app.use("/api/auth", authRouter);
  app.use("/api/users", usersRouter);
  app.use("/api/facilities", facilitiesRouter);
  app.use("/api/sources", sourcesRouter);
  app.use("/api/authorizations", authorizationsRouter);
  app.use("/api/inspections", inspectionsRouter);
  app.use("/api/findings", findingsRouter);
  app.use("/api/enforcement", enforcementRouter);
  app.use("/api/dashboard", dashboardRouter);
  app.use("/api/audit", auditRouter);
  app.use("/api", (_req, res) => res.status(404).json({ error: "Not found." }));
  app.use(errorHandler);
  return app;
}
