import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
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
import { certificatesRouter, verifyRouter } from "./routes/certificates";
import { documentsRouter } from "./routes/documents";
import { eventsRouter } from "./routes/events";
import { reportsRouter } from "./routes/reports";
import { checklistsRouter, integrationsRouter, settingsRouter } from "./routes/settings";
import { rolesRouter, usersRouter } from "./routes/users";
import { dosesRouter, workersRouter } from "./routes/workers";
import {
  departmentsRouter,
  eventWorkersRouter,
  followUpsRouter,
  lookupsRouter,
  notificationsRouter,
  qualificationsRouter,
  requestTypesRouter,
  statisticsRouter,
} from "./routes/processes";

export function createApp() {
  const app = express();
  // Behind a hosting provider's proxy (production) trust one hop, so secure cookies and client IPs work.
  app.set("trust proxy", process.env.NODE_ENV === "production" ? 1 : "loopback");
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());
  app.use(authenticate);

  app.get("/api/health", (_req, res) => res.json({ ok: true }));
  app.use("/api/auth", authRouter);
  app.use("/api/verify", verifyRouter); // public: licence verification by QR code
  app.use("/api/users", usersRouter);
  app.use("/api/roles", rolesRouter);
  app.use("/api/facilities", facilitiesRouter);
  app.use("/api/sources", sourcesRouter);
  app.use("/api/authorizations", certificatesRouter);
  app.use("/api/authorizations", authorizationsRouter);
  app.use("/api/workers", workersRouter);
  app.use("/api/doses", dosesRouter);
  app.use("/api/events", eventsRouter);
  app.use("/api/documents", documentsRouter);
  app.use("/api/settings", settingsRouter);
  app.use("/api/checklists", checklistsRouter);
  app.use("/api/integrations", integrationsRouter);
  app.use("/api/reports", reportsRouter);
  app.use("/api/inspections", inspectionsRouter);
  app.use("/api/findings", findingsRouter);
  app.use("/api/enforcement", enforcementRouter);
  app.use("/api/dashboard", dashboardRouter);
  app.use("/api/audit", auditRouter);
  app.use("/api/request-types", requestTypesRouter);
  app.use("/api/lookups", lookupsRouter);
  app.use("/api/notifications", notificationsRouter);
  app.use("/api/follow-ups", followUpsRouter);
  app.use("/api/departments", departmentsRouter);
  app.use("/api/qualifications", qualificationsRouter);
  app.use("/api/event-workers", eventWorkersRouter);
  app.use("/api/statistics", statisticsRouter);
  app.use("/api", (_req, res) => res.status(404).json({ error: "Not found." }));

  // In production the API also serves the built web app (one service, one address).
  const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web/dist");
  if (existsSync(webDist)) {
    app.use(express.static(webDist, { index: false, maxAge: "1h" }));
    app.get("*", (_req, res) => res.sendFile(path.join(webDist, "index.html")));
  }
  app.use(errorHandler);
  return app;
}
