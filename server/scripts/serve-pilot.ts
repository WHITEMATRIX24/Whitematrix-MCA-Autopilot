import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { unlink } from "node:fs/promises";
import { spawn } from "node:child_process";
import dotenv from "dotenv";
import express from "express";
import { signJwt } from "../src/middleware/auth.js";
import { once } from "node:events";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Load only allowlisted AI settings from server/.env so pilot DB/JWT/port stay isolated.
const serverEnvPath = resolve(dirname(fileURLToPath(import.meta.url)), "../.env");
if (existsSync(serverEnvPath)) {
  const parsed = dotenv.parse(readFileSync(serverEnvPath));
  const aiKeys = [
    "AI_PROVIDER",
    "GEMINI_API_KEY",
    "GEMINI_MODEL",
    "OPENAI_API_KEY",
    "OPENAI_MODEL",
    "ALLOW_EXTERNAL_AI",
  ] as const;
  for (const key of aiKeys) {
    if (process.env[key] === undefined && parsed[key] !== undefined && parsed[key].trim() !== "") {
      process.env[key] = parsed[key];
    }
  }
}

import { createApp } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";

import { pilot } from "./pilot.js";
import { createApprovedBrowser } from "../../extension/scripts/approved-browser.js";

const root = join(process.cwd(), ".mca-pilot");
const [db] = await prisma.$queryRaw<
  { ok: boolean }[]
>`SELECT current_database()='mca_prototype'
 AND current_user='mca_runtime' AND NOT has_table_privilege('filing_checks','UPDATE,DELETE,TRUNCATE') AS ok`;
if (!db.ok || process.env.PGHOST !== root)
  throw Error("Private pilot cluster required");
// This entry point is used only for the private loopback database.
const email = "partner@example.test";
const actor = await prisma.user.upsert({
  where: { email },
  update: {},
  create: {
    email,
    role: "ca_partner",
    fullName: "Synthetic CA",
    hashedPassword: "disabled",
  },
});
if (!actor.isActive || actor.role !== "ca_partner")
  throw Error("Invalid pilot identity");
const employee = await prisma.user.upsert({
  where: { email: "employee@local-pilot.example.test" },
  update: {},
  create: { email: "employee@local-pilot.example.test", role: "ca_associate", fullName: "Local Pilot Employee", hashedPassword: "disabled" },
});
if (!employee.isActive || employee.role !== "ca_associate" || employee.hashedPassword !== "disabled") {
  throw Error("Invalid pilot employee identity");
}
async function sharePilotCompanies(from: string, to: string) {
  await prisma.$executeRaw`INSERT INTO company_access ("companyId", "userId")
    SELECT "companyId", ${to}::uuid FROM company_access WHERE "userId" = ${from}::uuid
    ON CONFLICT DO NOTHING`;
}
const secret = randomBytes(32).toString("hex");
const pilotUrl = "http://127.0.0.1:4188";
const sessionCookie = "mca_pilot_session";
const approvedBrowser = createApprovedBrowser(pilotUrl + "/api/v1", secret);
const app = express();
let ready = false;
app.use(async (req, res, next) => {
  if (
    req.headers.host !== "127.0.0.1:4188" ||
    (req.headers.origin && req.headers.origin !== pilotUrl) ||
    (req.headers["sec-fetch-site"] === "cross-site" &&
      !(req.method === "GET" && req.path === "/"))
  ) {
    res.sendStatus(403);
    return;
  }
  if (req.path.startsWith("/api/") && req.path !== "/api/v1/health") {
    const seedRequest = req.headers.authorization === "Bearer " + secret;
    const cookie = req.headers.cookie?.split(";").some(
      (part) => part.trim() === `${sessionCookie}=${secret}`,
    );
    const office = req.headers.authorization === "Bearer local-pilot-ca" ? actor
      : req.headers.authorization === "Bearer local-pilot-employee" ? employee : null;
    const browserRequest = ready && cookie && office;
    if (!seedRequest && !browserRequest) {
      res.sendStatus(401);
      return;
    }
    const user = seedRequest ? actor : office!;
    try {
      if (!seedRequest && req.method === "GET" && req.path === "/api/v1/ca-review/queue" && user.id === actor.id) {
        await sharePilotCompanies(employee.id, actor.id);
      }
    } catch (error) { next(error); return; }
    res.locals.pilotEmployee = !seedRequest && user.id === employee.id;
    req.headers.authorization = "Bearer " + signJwt({ sub: user.id, email: user.email, role: user.role }, 60);
  }
  next();
});
app.use("/api/v1/auth", (_req, res) => {
  res.sendStatus(404);
});
app.post("/api/v1/local-pilot/aoc4-autofill", express.json({ limit: "4kb" }), async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!res.locals.pilotEmployee || req.headers.origin !== pilotUrl) { res.sendStatus(403); return; }
  const { action, companyId, financialYear } = req.body ?? {};
  if (!["open", "inspect", "fill", "close"].includes(action) || typeof companyId !== "string" ||
      !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(companyId) ||
      typeof financialYear !== "string" || !/^\d{4}-\d{2}$/.test(financialYear)) {
    res.status(400).json({ error: "Choose a company and financial year." });
    return;
  }
  try {
    if (!await prisma.companyAccess.findFirst({ where: { companyId, userId: employee.id, company: { archivedAt: null } } })) {
      res.status(404).json({ error: "Filing unavailable." });
      return;
    }
    // The local controller rechecks the current approval before opening or writing to a draft.
    res.json(await approvedBrowser(action, companyId, financialYear));
  } catch (error) {
    res.status(409).json({ error: error instanceof Error ? error.message : "Autofill stopped." });
  }
});
app.use(createApp());
// Page addresses such as /ca/approvals are handled by the React app, so they all get its index page.
app.get(/^\/(?:(?:employee|ca)(?:\/.*)?)?$/, (req, res, next) => {
  if (!ready) {
    res.status(503).send("The local pilot is starting. Refresh in a moment.");
    return;
  }
  res.setHeader("Cache-Control", "no-store");
  res.cookie(sessionCookie, secret, { httpOnly: true, sameSite: "strict", path: "/api/v1" });
  req.url = "/";
  next();
});
app.use(express.static(join(root, "ui")));
const server = app.listen(4188, "127.0.0.1");
await once(server, "listening");
try {
  const base = "http://127.0.0.1:4188/api/v1";
  const accessToken = secret;
  if (!(await prisma.company.count()))
    await pilot(base, accessToken, join(root, "sample"));
  await sharePilotCompanies(actor.id, employee.id);
  try {
    await unlink(join(root, "Open MCA.html"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  ready = true;
  console.log(`MCA Autopilot is running at ${pilotUrl}`);
  if (!process.argv.includes("--no-open")) {
    const browser = spawn(process.platform === "darwin" ? "open" : "xdg-open", [pilotUrl], {
      stdio: "ignore",
    });
    browser.on("error", () => console.log(`Open ${pilotUrl} in your browser.`));
    browser.unref();
  }
} catch (error) {
  server.close();
  await prisma.$disconnect();
  throw error;
}
