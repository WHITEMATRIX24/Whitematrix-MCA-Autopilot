import type { RequestHandler } from "express";
import { prisma } from "../db/prisma.js";

// Run after role checks, before reading file bodies or resolving field values.
export const companyAccess: RequestHandler = async (req, res, next) => {
  const actor = req.user!;
  if (actor.role === "admin") return next();
  try {
    const { companyId, jobId, filingId } = req.params;
    const id =
      companyId ??
      (jobId
        ? await prisma.processingJob.findUnique({
            where: { id: String(jobId) },
            select: { companyId: true },
          })
        : await prisma.filing.findUnique({
            where: { id: String(filingId) },
            select: { companyId: true },
          })
      )?.companyId;
    if (
      id &&
      (await prisma.companyAccess.findFirst({
        where: {
          companyId: String(id),
          userId: actor.sub,
          company: { archivedAt: null },
        },
      }))
    )
      return next();
    res.status(404).json({ error: "Resource unavailable." });
  } catch {
    res.status(403).json({ error: "Unable to confirm access." });
  }
};
