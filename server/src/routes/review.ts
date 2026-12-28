import {check} from "../services/checks.js";
import {companyAccess} from "../middleware/access.js";
import { Prisma } from "@prisma/client";
import { Router } from "express";
import { getFormMapping, isFinancialYear, validateFormPayload } from "@mca-autopilot/schemas";
import { prisma } from "../db/prisma.js";
import { requireAuth, requireRoles } from "../middleware/auth.js";
import { recordAuditEvent } from "../services/auditService.js";

export function createReviewRouter(): Router {
  const router = Router();

  router.get(
    "/companies/:companyId/extraction-review",
    requireAuth,
    requireRoles("admin", "ca_partner", "ca_associate", "reviewer"),
    companyAccess,
    async (req, res) => {
      try {
        const companyId = String(req.params.companyId);
        const {formType,formVersion} = getFormMapping(String(req.query.formType ?? "AOC-4"),req.query.formVersion?.toString());
        if(process.env.NODE_ENV!=="test"&&formType!=="AOC-4"){res.sendStatus(404);return;}
        const year = String(req.query.financialYear ?? "").trim();
        if (year && !isFinancialYear(year)) { res.status(400).json({error:"Invalid financial year."}); return; }
        const filing = await prisma.filing.findFirst({
          where: { companyId, formType, archivedAt: null,
            ...(req.query.formVersion || year ? {formVersion} : {}),
            ...(year ? {financialYear:year} : {}) },
          orderBy: { createdAt: "desc" },
          include: {
            fields: {
              orderBy: { section: "asc" },
              include: {
                selectedCandidate: {
                  include: { document: { select: { id: true, filename: true } } },
                },
                reviewedBy: { select: { id: true, fullName: true, email: true } },
              },
            },
            extractionCandidates: {
              where: { OR:[{documentId:null},{document:{archivedAt:null}}] },
              orderBy: { createdAt: "desc" },
              include: {
                document: { select: { id: true, filename: true } },
              },
            },
          },
        });

        if (!filing) {
          res.json({ filing: null, fields: [], candidates: [] });
          return;
        }

        res.json({
          filing: {
            id: filing.id,
            companyId: filing.companyId,
            formType: filing.formType,
            formVersion: filing.formVersion,
            financialYear: filing.financialYear,
            status: filing.status,
          },
          fields: filing.fields,
          candidates: filing.extractionCandidates,
        });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Failed to load extraction review.",
        });
      }
    },
  );

  router.post(
    "/filings/:filingId/fields/:fieldKey/review",
    requireAuth,
    requireRoles("ca_partner", "ca_associate"),
    companyAccess,
    async (req, res) => {
      try {
        const filingId = String(req.params.filingId);
        const fieldKey = String(req.params.fieldKey);
        const { action, candidateId, correctedValue } = req.body as {
          action: "approve" | "select" | "correct" | "reject";
          candidateId?: string;
          correctedValue?: string;
        };

        const field = await prisma.filingField.findUnique({
          include:{filing:true},
          where: { filingId_fieldKey: { filingId, fieldKey } },
        });
        if (!field || (process.env.NODE_ENV!=="test" && field.filing.formType!=="AOC-4")) {
          res.status(404).json({ error: `Field ${fieldKey} not found on filing ${filingId}.` });
          return;
        }

        const updated = await prisma.$transaction(async (tx) => {
          const now = new Date();
          await tx.$queryRaw`SELECT id FROM companies WHERE id = ${field.companyId}::uuid FOR UPDATE`;
          const current = await tx.filingField.findUniqueOrThrow({where:{id:field.id}});
          if (current.reviewedAt?.getTime() !== field.reviewedAt?.getTime() || current.validationStatus !== field.validationStatus || current.selectedCandidateId !== field.selectedCandidateId) throw new Error("Field changed. Reload the review.");
          let nextValue = field.verifiedValue;
          let nextCandidateId = field.selectedCandidateId;
          let nextReviewStatus = field.reviewStatus;

          if (action === "approve" || action === "select") {
            if (field.validationStatus === "conflict" && !candidateId) throw new Error("Choose a specific candidate to resolve this conflict.");
            const targetCandId = candidateId ?? field.selectedCandidateId;
            if (!targetCandId) {
              throw new Error("No candidate available to approve; use manual correction.");
            }
            const cand = await tx.extractionCandidate.findFirst({
              where: { id: targetCandId, filingId, fieldKey, OR:[{documentId:null},{document:{archivedAt:null}}] },
            });
            if (!cand) {
              throw new Error("Selected candidate does not belong to this filing and field.");
            }
            nextValue = cand.extractedValue;
            nextCandidateId = cand.id;
            nextReviewStatus = action === "select" ? "edited" : "approved";

            await tx.extractionCandidate.updateMany({
              where: { filingId, fieldKey, id: { not: cand.id } },
              data: { candidateStatus: "superseded" },
            });
            await tx.extractionCandidate.update({
              where: { id: cand.id },
              data: { candidateStatus: "selected" },
            });
          } else if (action === "correct") {
            if (typeof correctedValue !== "string" || correctedValue.trim() === "") {
              throw new Error("correctedValue is required for manual correction.");
            }
            nextValue = correctedValue.trim();
            nextReviewStatus = "edited";
            await tx.extractionCandidate.updateMany({
              where: { filingId, fieldKey },
              data: { candidateStatus: "superseded" },
            });
          } else if (action === "reject") {
            nextValue = null;
            nextReviewStatus = "rejected";
            await tx.extractionCandidate.updateMany({
              where: { filingId, fieldKey },
              data: { candidateStatus: "rejected" },
            });
          } else {
            throw new Error("Invalid review action.");
          }

          const valCheck = validateFormPayload(field.filing.formType, { [fieldKey]: nextValue },field.filing.formVersion,true);
          const issue = valCheck.issues.find((i) => i.fieldKey === fieldKey);

          if (action !== "reject" && (issue || !nextValue?.trim())) throw new Error(issue?.message ?? "Missing value");
          if (fieldKey === "cin" && action !== "reject") {
            const company = await tx.company.findUniqueOrThrow({where:{id:field.companyId},select:{cin:true}});
            if (nextValue?.trim().toUpperCase() !== company.cin.toUpperCase()) {
              throw new Error("The CIN must match the selected company.");
            }
          }
          if (fieldKey === "financialYear" && action !== "reject" && !/^\d{4}\s*[-/]\s*(?:\d{2}|\d{4})$/.test(nextValue ?? "")) {
            throw new Error("Use a financial year such as 2025-26.");
          }
          if (fieldKey === "financialYear" && action !== "reject" &&
              getFormMapping(field.filing.formType,field.filing.formVersion).financialYearRequired &&
              nextValue !== field.filing.financialYear) throw new Error("The reviewed year must match the filing period.");
          if (fieldKey === "financialYear" && !field.filing.financialYear && nextValue) {
            await tx.filing.update({where:{id:filingId},data:{financialYear:nextValue.replace(/\s/g,"")}});
          }
          const savedField = await tx.filingField.update({
            where: { id: field.id },
            data: {
              verifiedValue: nextValue,
              selectedCandidateId: nextCandidateId,
              validationStatus:
                action === "reject" ? "missing" : issue ? issue.status : "valid",
              validationMessage:
                action === "reject"
                  ? "Candidate rejected by CA."
                  : issue
                    ? issue.message
                    : null,
              conflictSummary: Prisma.DbNull,
              reviewStatus: nextReviewStatus,
              reviewedById: req.user?.sub ?? null,
              reviewedAt: now,
            },
          });

          await recordAuditEvent(
            {
              actorUserId: req.user?.sub ?? null,
              actorEmail: req.user?.email ?? null,
              action: `field.${action}`,
              resourceType: "filing_field",
              resourceId: savedField.id,
              ipAddress: req.ip,
              details: { filingId, fieldKey },
            },
            tx,
          );

          await check(tx,filingId,"field."+action,req.user!.sub);
          return savedField;
        });

        res.json({ field: updated });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : "Failed to review field.",
        });
      }
    },
  );

  router.post(
    "/filings/:filingId/fields/:fieldKey/promote",
    requireAuth,
    requireRoles("admin", "ca_partner", "ca_associate"),
    companyAccess,
    async (req, res) => {
      try {
        const filingId = String(req.params.filingId);
        const fieldKey = String(req.params.fieldKey);

        const field = await prisma.filingField.findUnique({
          where: { filingId_fieldKey: { filingId, fieldKey } },
          include: {
            filing: true,
            selectedCandidate: true,
          },
        });

        if (!field || (process.env.NODE_ENV!=="test" && field.filing.formType!=="AOC-4")) {
          res.status(404).json({ error: "Field not found." });
          return;
        }
        if (
          !["approved", "edited"].includes(field.reviewStatus) ||
          field.validationStatus !== "valid" || field.verifiedValue === null
        ) {
          res.status(400).json({
            error: "Only CA-approved or edited fields can be promoted to Verified Company Facts.",
          });
          return;
        }

        const promoted = await prisma.$transaction(async (tx) => {
          const now = new Date();
          await tx.$queryRaw`SELECT id FROM companies WHERE id = ${field.companyId}::uuid FOR UPDATE`;
          const latest = await tx.filingField.findUniqueOrThrow({where:{id:field.id}});
          if (latest.reviewStatus !== field.reviewStatus || latest.validationStatus !== "valid" ||
              latest.reviewedAt?.getTime() !== field.reviewedAt?.getTime()) throw new Error("Reload the updated field.");
          const currentFact = await tx.companyFact.findFirst({
            where: {
              companyId: field.companyId,
              factKey: field.fieldKey,
              financialYear: field.filing.financialYear,
              isCurrent: true,
            },
          });

          const history = await tx.companyFact.aggregate({
            where: { companyId: field.companyId, factKey: field.fieldKey, financialYear: field.filing.financialYear },
            _max: { version: true },
          });
          const nextVersion = (history._max.version ?? 0) + 1;
          // Retire the current row before inserting its successor: PostgreSQL
          // enforces one current fact per company, key and financial year.
          if (currentFact) {
            await tx.companyFact.update({where:{id:currentFact.id},data:{isCurrent:false,effectiveTo:now}});
          }
          const newFact = await tx.companyFact.create({
            data: {
              companyId: field.companyId,
              factKey: field.fieldKey,
              factValue: { value: field.verifiedValue, label: field.fieldLabel },
              financialYear: field.filing.financialYear,
              version: nextVersion,
              isCurrent: true,
              effectiveFrom: now,
              sourceDocumentId: field.selectedCandidate?.documentId ?? null,
              sourcePage: field.selectedCandidate?.sourcePage ?? null,
              sourceFilingId: field.filingId,
              verifiedById: req.user?.sub ?? null,
              verifiedAt: now,
            },
          });

          if (currentFact) {
            await tx.companyFact.update({
              where: { id: currentFact.id },
              data: {
                isCurrent: false,
                effectiveTo: now,
                supersededByFactId: newFact.id,
              },
            });
          }

          await tx.filingField.update({
            where: { id: field.id },
            data: { sourceCompanyFactId: newFact.id },
          });

          await recordAuditEvent(
            {
              actorUserId: req.user?.sub ?? null,
              actorEmail: req.user?.email ?? null,
              action: "company_fact.promoted",
              resourceType: "company_fact",
              resourceId: newFact.id,
              ipAddress: req.ip,
              details: {
                companyId: field.companyId,
                factKey: field.fieldKey,
                version: nextVersion,
              },
            },
            tx,
          );

          await check(tx,filingId,"fact.promote",req.user!.sub);
          return newFact;
        });

        res.json({ fact: promoted });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : "Failed to promote fact.",
        });
      }
    },
  );

  router.get(
    "/companies/:companyId/facts",
    requireAuth,
    requireRoles("admin", "ca_partner", "ca_associate", "reviewer"),
    companyAccess,
    async (req, res) => {
      try {
        const companyId = String(req.params.companyId);
        const rows = await prisma.companyFact.findMany({
          where: { companyId },
          orderBy: [{ factKey: "asc" }, { version: "desc" }],
          include: {
            sourceDocument: { select: { id: true, filename: true } },
            verifiedBy: { select: { id: true, fullName: true, email: true } },
          },
        });
        res.json({ facts: rows });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Failed to list company facts.",
        });
      }
    },
  );

  return router;
}
