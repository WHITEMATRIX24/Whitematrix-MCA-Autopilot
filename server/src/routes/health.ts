import { Router } from "express";
import { listSupportedForms } from "@mca-autopilot/schemas";
import { checkDatabaseHealth } from "../db/prisma.js";
import { loadConfig } from "../config/env.js";

export function createHealthRouter(
  dbHealthCheck: () => Promise<{ ok: boolean; detail: string }> = checkDatabaseHealth,
): Router {
  const router = Router();

  router.get("/health", async (_req, res) => {
    const config = loadConfig();
    const db = await dbHealthCheck();

    const status = db.ok ? "ok" : "degraded";
    const httpCode = db.ok ? 200 : 503;

    res.status(httpCode).json({
      status,
      service: "mca-autopilot-server",
      environment: config.nodeEnv,
      database: db.ok ? "ok" : "error",
      databaseDetail: db.ok ? "connected" : "Database connection unavailable",
      supportedForms: listSupportedForms(),
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}
