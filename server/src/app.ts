import {checksRouter} from "./routes/checks.js";
import {masterRouter} from "./routes/master.js";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { loadConfig } from "./config/env.js";
import { createAuthRouter } from "./routes/auth.js";
import { createAutofillRouter } from "./routes/autofill.js";
import { createCompaniesRouter } from "./routes/companies.js";
import { createCoverageRouter } from "./routes/coverage.js";
import { createCaApprovalRouter } from "./routes/caApproval.js";
import { createDocumentsRouter } from "./routes/documents.js";
import { createHealthRouter } from "./routes/health.js";
import { createReviewRouter } from "./routes/review.js";
import {
  PrismaAutofillDataProvider,
  SyntheticPocDataProvider,
  type AutofillDataProvider,
} from "./services/pocDataService.js";

export interface AppDependencies {
  dbHealthCheck?: () => Promise<{ ok: boolean; detail: string }>;
  autofillProvider?: AutofillDataProvider;
}

export function createApp(deps: AppDependencies = {}) {
  const config = loadConfig();
  const app = express();

  const autofillProvider =
    deps.autofillProvider ??
    (config.useSyntheticPocData
      ? new SyntheticPocDataProvider()
      : new PrismaAutofillDataProvider());

  const isProd = config.nodeEnv === "production";
  app.use(
    helmet({
      // Only enforce HTTPS upgrade/HSTS in production; local HTTP loopback (127.0.0.1:4188)
      // fails to load JS/CSS in Safari when upgrade-insecure-requests is sent.
      hsts: isProd,
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          upgradeInsecureRequests: isProd ? [] : null,
        },
      },
    }),
  );
  app.use((_req,res,next)=>{res.set("Cache-Control","no-store");next();});
  app.use(
    cors({
      origin: (origin, callback) => {
        if (
          !origin ||
          config.corsOrigins.includes(origin) ||
          (config.nodeEnv !== "production" && origin.startsWith("chrome-extension://"))
        ) {
          callback(null, true);
          return;
        }
        callback(new Error("CORS origin not allowed"));
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "2mb" }));

  app.use(config.apiV1Prefix, createHealthRouter(deps.dbHealthCheck));
  app.use(config.apiV1Prefix, createAuthRouter());
  app.use(config.apiV1Prefix, createAutofillRouter(autofillProvider));
  app.use(config.apiV1Prefix, createCompaniesRouter());
  app.use(config.apiV1Prefix, masterRouter());
  app.use(config.apiV1Prefix, checksRouter());
  app.use(config.apiV1Prefix, createDocumentsRouter());
  app.use(config.apiV1Prefix, createReviewRouter());
  app.use(config.apiV1Prefix, createCoverageRouter());
  app.use(config.apiV1Prefix, createCaApprovalRouter());

  return app;
}
