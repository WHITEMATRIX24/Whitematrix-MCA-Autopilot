import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import type { UserRole } from "@mca-autopilot/schemas";
import { loadConfig } from "../config/env.js";
import { prisma } from "../db/prisma.js";

export interface AuthClaims {
  sub: string;
  email: string;
  role: UserRole;
  iat: number;
  exp: number;
}

export const DATABASE_DOWN = "The server can't reach its database. Try again shortly.";

declare global {
  namespace Express {
    interface Request {
      user?: AuthClaims;
    }
  }
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input).toString("base64url");
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, "base64url").toString("utf8");
}

export function signJwt(
  payload: Omit<AuthClaims, "iat" | "exp">,
  expiresInSeconds?: number,
): string {
  const config = loadConfig();
  const now = Math.floor(Date.now() / 1000);
  const claims: AuthClaims = {
    ...payload,
    iat: now,
    exp: now + (expiresInSeconds ?? config.jwtExpiresInSeconds),
  };

  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64UrlEncode(JSON.stringify(claims));
  const signingInput = `${header}.${body}`;
  const signature = createHmac("sha256", config.jwtSecret)
    .update(signingInput)
    .digest("base64url");

  return `${signingInput}.${signature}`;
}

export function verifyJwt(token: string): AuthClaims {
  const config = loadConfig();
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new Error("Malformed token");
  }

  const [header, body, providedSig] = parts;
  const expectedSig = createHmac("sha256", config.jwtSecret)
    .update(`${header}.${body}`)
    .digest("base64url");

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error("Invalid token signature");
  }

  const claims = JSON.parse(base64UrlDecode(body)) as AuthClaims;
  const now = Math.floor(Date.now() / 1000);
  if (typeof claims.exp !== "number" || claims.exp < now) {
    throw new Error("Token expired");
  }
  return claims;
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }

  let claims: AuthClaims;
  try {
    claims = verifyJwt(authHeader.slice("Bearer ".length).trim());
  } catch {
    res.status(401).json({ error: "Invalid or expired authentication token." });
    return;
  }
  if (loadConfig().nodeEnv !== "test" || process.env.REQUIRE_REAL_AUTH === "true") {
    try {
      const user = await prisma.user.findUnique({ where: { id: claims.sub }, select: { email: true, role: true, isActive: true, updatedAt: true } });
      if (!user || !user.isActive || user.role !== claims.role || user.email !== claims.email
        // A password reset or deactivation ends earlier sessions. Tokens record whole seconds.
        || (claims.iat + 1) * 1000 <= user.updatedAt.getTime()) {
        res.status(401).json({ error: "Session no longer valid. Sign in again." });
        return;
      }
    } catch (err) {
      // Not a 401: that would sign everyone out whenever the database is briefly away.
      console.error("Sign-in check failed.", err);
      res.status(503).json({ error: DATABASE_DOWN });
      return;
    }
  }
  req.user = claims;
  next();
}

export function requireRoles(...allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({ error: "Insufficient permissions for this operation." });
      return;
    }
    next();
  };
}
