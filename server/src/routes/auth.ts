import { Router, type NextFunction, type Request, type Response } from "express";
import type { UserRole } from "@prisma/client";
import { loadConfig } from "../config/env.js";
import { signJwt, requireAuth } from "../middleware/auth.js";
import { prisma } from "../db/prisma.js";
import { recordAuditEvent } from "../services/auditService.js";
import { createFirstAdministrator, hasAdministrator, listAccounts, resetPassword, setAccountActive } from "../services/accounts.js";
import { hashPassword, verifyPassword } from "../services/passwordService.js";

const WINDOW_MS = 15 * 60 * 1000;
const attempts = new Map<string, { count: number; until: number }>();
function allowAttempt(key: string, limit: number) {
  const now = Date.now();
  if (attempts.size >= 10000) for (const [k,v] of attempts) if (v.until <= now) attempts.delete(k);
  const old = attempts.get(key);
  if (!old || old.until <= now) {
    if (attempts.size >= 10000 && !old) return false;
    attempts.set(key, { count: 1, until: now + WINDOW_MS }); return true;
  }
  if (old.count >= limit) return false;
  old.count++; return true;
}
const ROLES: readonly UserRole[] = ["ca_associate", "ca_partner", "admin"];
const PASSWORD_RULE = "Use a password of at least 12 characters.";
const goodPassword = (value: unknown): value is string =>
  typeof value === "string" && value.length >= 12 && Buffer.byteLength(value) <= 1024;

/** The checked name, email and password of a new account, or what to fix. */
function readAccount(body: any) {
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const fullName = typeof body?.fullName === "string" ? body.fullName.trim() : "";
  if (!fullName || fullName.length > 255) return "Enter the full name.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) return "Enter a valid work email.";
  if (!goodPassword(body.password)) return PASSWORD_RULE;
  return { email, fullName, password: body.password };
}

/** True for someone at the computer that runs the server. A proxy on that computer passes other people on, so it does not count. */
const atThisComputer = (req: Request) =>
  ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.ip ?? "") &&
  (loadConfig().trustProxy || !["forwarded", "x-forwarded-for", "x-real-ip"].some((h) => req.headers[h]));

const requestsOpen = () => process.env.ALLOW_ACCOUNT_REQUESTS !== "false";
const canSetUp = async (req: Request) => requestsOpen() && atThisComputer(req) && !(await hasAdministrator());

const attempt = (failure: string, handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => {
    handler(req, res, next).catch((err) => { console.error(failure, err); res.status(503).json({ error: failure }); });
  };

export function createAuthRouter(): Router {
  const router = Router();
  // While there is no administrator, the login page offers to create one.
  router.get("/auth/setup", attempt("The server can't check its accounts.", async (req, res) =>
    res.json({ firstAccount: await canSetUp(req) })));

  // The first person on this computer becomes the administrator. Everyone else waits for an administrator's approval.
  router.post("/auth/register", attempt("Your request could not be saved. Try again shortly.", async (req, res) => {
    if (!requestsOpen()) return res.status(403).json({ error: "New accounts are closed. Contact your administrator." });
    const account = readAccount(req.body);
    if (typeof account === "string") return res.status(400).json({ error: account });
    if (!allowAttempt("register-ip:" + (req.ip || "unknown"), 20)) return res.status(429).json({ error: "Too many requests. Try again in 15 minutes." });
    const { email, fullName } = account;
    const hashedPassword = await hashPassword(account.password);
    const role: UserRole = req.body.role === "ca_partner" ? "ca_partner" : "ca_associate";
    if (await canSetUp(req)) {
      const result = await createFirstAdministrator({ email, fullName, hashedPassword, role });
      if (result === "created") return res.status(201).json({ active: true, message: "Administrator account created." });
      if (result === "email_taken") return res.status(409).json({ error: "That email already has an account. Use another email for the administrator." });
    }
    await prisma.user.upsert({ where: { email }, update: {}, create: { email, fullName, hashedPassword, role, isActive: false } });
    res.status(202).json({ active: false, message: "Request sent. You can sign in once your administrator approves it." });
  }));

  const admin = [requireAuth, attempt("Unable to check your account.", async (req, res, next) => {
    const actor = await prisma.user.findUnique({ where: { id: req.user!.sub } });
    if (!actor?.isActive || actor.role !== "admin" || actor.email !== req.user!.email) return res.status(403).json({ error: "Administrator access required." });
    next();
  })];
  const actor = (req: Request) => ({ id: req.user!.sub, email: req.user!.email });
  /** Finds the account in the address, or answers 404. */
  async function target(req: Request, res: Response) {
    const found = /^[0-9a-f-]{36}$/i.test(String(req.params.id)) ? (await listAccounts()).find((a) => a.id === req.params.id) : undefined;
    if (!found) res.status(404).json({ error: "That account no longer exists." });
    return found;
  }

  router.get("/auth/accounts", admin, attempt("Unable to load accounts.", async (_req, res) => res.json({ accounts: await listAccounts() })));

  router.post("/auth/accounts", admin, attempt("Unable to create the account.", async (req, res) => {
    const account = readAccount(req.body);
    if (typeof account === "string") return res.status(400).json({ error: account });
    if (!ROLES.includes(req.body.role)) return res.status(400).json({ error: "Choose what this person does." });
    const { email, fullName } = account;
    if (await prisma.user.findUnique({ where: { email } })) return res.status(409).json({ error: "That email already has an account or a request." });
    const hashedPassword = await hashPassword(account.password);
    const made = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({ data: { email, fullName, hashedPassword, role: req.body.role } });
      await recordAuditEvent({ actorUserId: actor(req).id, actorEmail: actor(req).email, action: "account.create", resourceType: "user", resourceId: user.id, details: { role: user.role } }, tx);
      return user;
    });
    res.status(201).json({ account: { id: made.id, email, fullName, role: made.role } });
  }));

  router.post("/auth/accounts/:id/approve", admin, attempt("Unable to approve the account.", async (req, res) => {
    const role: UserRole = req.body?.role;
    if (req.body?.verifiedFirmMember !== true) return res.status(400).json({ error: "Confirm who this person is first." });
    if (!ROLES.includes(role)) return res.status(400).json({ error: "Choose what this person does." });
    const account = await target(req, res);
    if (!account) return;
    const approved = account.waiting && await prisma.$transaction(async (tx) => {
      const { count } = await tx.user.updateMany({ where: { id: account.id, isActive: false }, data: { isActive: true, role } });
      if (count) await recordAuditEvent({ actorUserId: actor(req).id, actorEmail: actor(req).email, action: "account.approve", resourceType: "user", resourceId: account.id, details: { role } }, tx);
      return count > 0;
    });
    if (!approved) return res.status(404).json({ error: "This request was already answered." });
    res.json({ approved: true });
  }));

  router.post("/auth/accounts/:id/password", admin, attempt("Unable to change the password.", async (req, res) => {
    if (!goodPassword(req.body?.password)) return res.status(400).json({ error: PASSWORD_RULE });
    const account = await target(req, res);
    if (!account) return;
    await resetPassword({ id: account.id }, req.body.password, actor(req));
    attempts.delete("email:" + account.email);
    res.json({ changed: true });
  }));

  // Also declines a request: a blocked account is no longer waiting.
  router.post("/auth/accounts/:id/active", admin, attempt("Unable to change the account.", async (req, res) => {
    const isActive = req.body?.isActive;
    if (typeof isActive !== "boolean") return res.status(400).json({ error: "Choose whether to block or unblock." });
    const account = await target(req, res);
    if (!account) return;
    if (account.id === actor(req).id) return res.status(409).json({ error: "You can't block your own account." });
    if (isActive && account.waiting) return res.status(409).json({ error: "Approve this request instead." });
    await setAccountActive({ id: account.id }, isActive, actor(req));
    res.json({ isActive });
  }));

  router.post("/auth/login", async (req, res) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!email || email.length > 255 || !password || Buffer.byteLength(password) > 1024) {
      res.status(400).json({ error: "Enter a valid email and password." }); return;
    }
    if (!allowAttempt("ip:" + (req.ip || "unknown"), 30) || !allowAttempt("email:" + email, 8)) {
      res.status(429).json({ error: "Too many attempts. Try again in 15 minutes." }); return;
    }
    try {
      const user = await prisma.user.findUnique({ where: { email } });
      const verified = await verifyPassword(password, user?.hashedPassword);
      if (!user || !user.isActive || !verified) {
        res.status(401).json({ error: "Invalid email or password." }); return;
      }
      // Only failures count towards the limits.
      attempts.delete("email:" + email);
      const fromHere = attempts.get("ip:" + (req.ip || "unknown"));
      if (fromHere) fromHere.count--;
      const accessToken = signJwt({ sub: user.id, email: user.email, role: user.role });
      res.setHeader("Cache-Control", "no-store");
      res.json({ accessToken, tokenType: "Bearer", role: user.role, expiresInSeconds: loadConfig().jwtExpiresInSeconds });
    } catch (err) {
      console.error("Sign-in failed.", err);
      res.status(503).json({ error: "Sign-in service unavailable. Try again later." });
    }
  });
  return router;
}
