import { Router } from "express";
import { prisma } from "../db/prisma.js";
import { requireAuth, requireRoles } from "../middleware/auth.js";
import { companyAccess } from "../middleware/access.js";
import { check } from "../services/checks.js";
export function checksRouter() {
  const router = Router(),
    path = "/filings/:filingId/checks";
  router.get(path, requireAuth, companyAccess, async (req, res) => {
    try {
      const filingId = String(req.params.filingId);
      const current = await prisma.filingCheck.findFirst({
        where: { filingId },
        orderBy: { revision: "desc" },
      });
      const approvals = await prisma.filingCheck.findMany({
        where: { filingId, trigger: "approval" },
        orderBy: { revision: "desc" },
      });
      res.json({ current, approvals });
    } catch {
      res.sendStatus(400);
    }
  });
  router.post(
    path,
    requireAuth,
    requireRoles("ca_partner"),
    companyAccess,
    async (req, res) => {
      try {
        const filingId = String(req.params.filingId);
        const result = await prisma.$transaction(async (tx) => {
          const filing = await tx.filing.findUniqueOrThrow({
            where: { id: filingId },
          });
          await tx.$queryRaw`SELECT id FROM companies WHERE id=${filing.companyId}::uuid FOR UPDATE`;
          if (filing.formType !== "AOC-4" || req.body?.confirm !== true)
            throw Error();
          return check(
            tx,
            filingId,
            "approval",
            req.user!.sub,
            req.body.revision,
          );
        });
        res.json(result);
      } catch {
        res
          .status(409)
          .json({
            error:
              "Filing changed or checks outstanding. Refresh before approval.",
          });
      }
    },
  );
  return router;
}
