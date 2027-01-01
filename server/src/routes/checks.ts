import { Router } from "express";
import { prisma } from "../db/prisma.js";
import { requireAuth } from "../middleware/auth.js";
import { companyAccess } from "../middleware/access.js";

/** Approval records share this table but hold the signed dataset, not check results. */
const APPROVAL_TRIGGERS = ["employee_approval", "ca_final_approval", "ca_returned", "approval_invalidated"];

export function checksRouter() {
  const router = Router();
  router.get("/filings/:filingId/checks", requireAuth, companyAccess, async (req, res) => {
    try {
      const current = await prisma.filingCheck.findFirst({
        where: { filingId: String(req.params.filingId), trigger: { notIn: APPROVAL_TRIGGERS } },
        orderBy: { revision: "desc" },
      });
      res.json({ current });
    } catch {
      res.sendStatus(400);
    }
  });
  return router;
}
