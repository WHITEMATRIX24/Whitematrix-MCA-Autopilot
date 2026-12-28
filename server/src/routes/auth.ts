import { Router } from "express";
import type { UserRole } from "@mca-autopilot/schemas";
import { loadConfig } from "../config/env.js";
import { signJwt, requireAuth } from "../middleware/auth.js";
import { prisma } from "../db/prisma.js";
import { hashPassword, verifyPassword } from "../services/passwordService.js";

const ALLOWED_POC_ROLES: UserRole[] = ["admin", "ca_partner", "ca_associate", "reviewer"];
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
export function createAuthRouter(): Router {
  const router = Router();
  // Registration creates an inactive account only. An operator must approve
  // access to this single-firm deployment after verifying the applicant.
  router.post("/auth/register", async (req,res) => {
    if (process.env.ALLOW_ACCOUNT_REQUESTS !== "true") {
      res.status(403).json({error:"Registration is closed. Contact your firm administrator."}); return;
    }
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const fullName = typeof req.body?.fullName === "string" ? req.body.fullName.trim() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length>255 || !fullName || fullName.length>255 || password.length<12 || Buffer.byteLength(password)>1024) {
      res.status(400).json({error:"Enter your name, work email and a password of at least 12 characters."}); return;
    }
    if (!allowAttempt("register-ip:"+(req.ip || "unknown"), 5)) {
      res.status(429).json({error:"Too many requests. Try again later."}); return;
    }
    try {
      const hashedPassword = await hashPassword(password);
      await prisma.user.upsert({where:{email},update:{},create:{email,fullName,hashedPassword,role:"ca_associate",isActive:false}});
      res.setHeader("Cache-Control","no-store");
      res.status(202).json({message:"If eligible, your account request will be reviewed by your firm administrator."});
    } catch { res.status(503).json({error:"Registration service unavailable."}); }
  });
  router.get("/auth/pending-users", requireAuth, async (req,res) => {
    try {
      const actor = await prisma.user.findUnique({where:{id:req.user!.sub}});
      if (!actor?.isActive || actor.role !== "admin" || actor.email !== req.user!.email || req.user!.role !== "admin") {res.status(403).json({error:"Administrator access required."});return;}
      res.setHeader("Cache-Control","no-store");
      res.json({users:await prisma.user.findMany({where:{isActive:false,role:"ca_associate"},select:{id:true,email:true,fullName:true,createdAt:true},orderBy:{createdAt:"desc"},take:100})});
    } catch {res.status(503).json({error:"Unable to load accounts."});}
  });
  router.post("/auth/pending-users/:id/approve", requireAuth, async (req,res) => {
    try {
      const actor=await prisma.user.findUnique({where:{id:req.user!.sub}});
      if (!actor?.isActive || actor.role!=="admin" || actor.email!==req.user!.email || req.user!.role!=="admin") {res.status(403).json({error:"Administrator access required."});return;}
      if(req.body?.verifiedFirmMember!==true || !/^[0-9a-f-]{36}$/i.test(req.params.id)){res.status(400).json({error:"Confirm identity and firm membership first."});return;}
      const result=await prisma.$transaction(async tx=>{
        const changed=await tx.user.updateMany({where:{id:req.params.id,isActive:false,role:"ca_associate"},data:{isActive:true}});
        if(changed.count) await tx.auditLog.create({data:{actorUserId:actor.id,actorEmail:actor.email,action:"account.approve",resourceType:"user",resourceId:req.params.id}});
        return changed.count;
      });
      if(!result){res.status(404).json({error:"No eligible pending account."});return;}
      res.json({approved:true});
    } catch {res.status(503).json({error:"Unable to approve account."});}
  });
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
      const accessToken = signJwt({ sub: user.id, email: user.email, role: user.role });
      res.setHeader("Cache-Control", "no-store");
      res.json({ accessToken, tokenType: "Bearer", role: user.role, expiresInSeconds: loadConfig().jwtExpiresInSeconds });
    } catch {
      res.status(503).json({ error: "Sign-in service unavailable. Try again later." });
    }
  });
  router.post("/auth/poc-token", (req, res) => {
    const config = loadConfig();
    if (config.nodeEnv === "production" || process.env.REQUIRE_REAL_AUTH === "true") {
      res.status(403).json({ error: "POC token endpoint is disabled when real authentication is required." }); return;
    }
    const requestedRole = (req.body?.role ?? "ca_associate") as UserRole;
    const role: UserRole = ALLOWED_POC_ROLES.includes(requestedRole) ? requestedRole : "ca_associate";
    const email = String(req.body?.email ?? "poc-ca@placeholder.example");
    const accessToken = signJwt({ sub: "00000000-0000-4000-8000-000000000001", email, role });
    res.json({ accessToken, tokenType: "Bearer", role, expiresInSeconds: config.jwtExpiresInSeconds });
  });
  return router;
}
