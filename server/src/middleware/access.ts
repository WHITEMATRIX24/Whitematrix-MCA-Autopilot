import type { RequestHandler } from "express";
import { prisma } from "../db/prisma.js";
import { DATABASE_DOWN } from "./auth.js";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Run after role checks, before reading file bodies or resolving field values.
export const companyAccess: RequestHandler = async (req, res, next) => {
  const { sub, role } = req.user!;
  const { companyId, jobId, filingId } = req.params;
  const where = { id: String(companyId ?? jobId ?? filingId) };
  const select = { companyId: true };
  try {
    const id = !UUID.test(where.id) ? null
      : companyId ? where.id
      : (jobId ? await prisma.processingJob.findUnique({ where, select }) : await prisma.filing.findUnique({ where, select }))?.companyId;
    const company = id && await prisma.company.findFirst({
      where: { id, archivedAt: null, ...(role === "admin" ? {} : { access: { some: { userId: sub } } }) },
      select: { id: true },
    });
    if (company) return next();
    res.status(404).json({ error: "Resource unavailable." });
  } catch (err) {
    console.error("Access check failed.", err);
    res.status(503).json({ error: DATABASE_DOWN });
  }
};
