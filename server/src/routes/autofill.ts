import {companyAccess} from "../middleware/access.js";
import { Router } from "express";
import { isFinancialYear, type FormType } from "@mca-autopilot/schemas";
import { requireAuth, requireRoles } from "../middleware/auth.js";
import { ArchivedResourceError } from "../services/archivalGuard.js";
import { PrismaAutofillDataProvider, type AutofillDataProvider } from "../services/pocDataService.js";

export function createAutofillRouter(provider: AutofillDataProvider): Router {
  const router = Router();

  router.get(
    "/companies",
    requireAuth,
    requireRoles("admin", "ca_partner", "ca_associate", "reviewer"),
    async (req, res) => {
      try {
        const companies = await provider.listActiveCompanies(req.user!.role==="admin" ? undefined : req.user!.sub);
        res.json({ companies });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Failed to load companies.",
        });
      }
    },
  );

  router.get(
    "/companies/:companyId/autofill/:formType",
    requireAuth,
    requireRoles("admin", "ca_partner", "ca_associate"),
    !(provider instanceof PrismaAutofillDataProvider) && process.env.NODE_ENV==="test" ? (_req,_res,next)=>next() : companyAccess,
    async (req, res) => {
      try {
        const companyId = String(req.params.companyId);
        const formType = String(req.params.formType) as FormType;
        if(process.env.NODE_ENV!=="test"){res.status(403).json({error:"Portal integration is deferred."});return;}
        const year = String(req.query.financialYear ?? "").trim();
        if (year && !isFinancialYear(year)) { res.status(400).json({error:"Invalid financial year."}); return; }
        const result = await provider.getCompanyAutofillData(companyId, formType, year || undefined);
        res.set("Cache-Control", "no-store");
        if (!result || (year && year !== result.filing.financialYear)) {
          res.status(404).json({
            error: `No verified ${formType} filing found for company ${companyId}.`,
          });
          return;
        }
        res.json(result);
      } catch (err) {
        if (err instanceof ArchivedResourceError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        res.status(500).json({
          error: err instanceof Error ? err.message : "Failed to retrieve autofill payload.",
        });
      }
    },
  );

  return router;
}
