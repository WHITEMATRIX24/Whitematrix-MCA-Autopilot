import { Router } from "express";
import { isFinancialYear } from "@mca-autopilot/schemas";
import { prisma } from "../db/prisma.js";
import { companyAccess } from "../middleware/access.js";
import { requireAuth, requireRoles } from "../middleware/auth.js";
import {
  buildImmutableSnapshot,
  computeDatasetHash,
  isDistinctApprover,
  loadSupplementalCandidates,
  type ImmutableApprovalSnapshot,
} from "../services/approvalWorkflow.js";
import { buildFieldMappingSnapshot } from "../services/aocMappingEngine.js";
import { INVENTORY_ID_TO_KEY } from "../services/aocCoverage.js";
import { runValidationEngine } from "../services/validationEngine.js";

async function loadCompanyFilingContext(companyId: string, financialYear: string) {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { id: true, name: true, cin: true },
  });
  if (!company) return null;

  const documents = await prisma.document.findMany({
    where: {
      companyId,
      archivedAt: null,
      OR: [
        { yearLabel: financialYear },
        { ocrMetadata: { path: ["financialYear"], equals: financialYear } },
        {
          filingLinks: {
            some: {
              filing: { companyId, formType: "AOC-4", financialYear, archivedAt: null },
            },
          },
        },
      ],
    },
    select: {
      id: true,
      filename: true,
      fileType: true,
      processingStatus: true,
      scanStatus: true,
      docType: true,
      sha256Checksum: true,
    },
  });

  const masterVersions = await prisma.masterVersion.findMany({
    where: { companyId, status: "verified" },
    select: { id: true, kind: true, recordKey: true, version: true, data: true },
    orderBy: { recordKey: "asc" },
  });

  const filing = await prisma.filing.findFirst({
    where: { companyId, formType: "AOC-4", financialYear, archivedAt: null },
    orderBy: { createdAt: "desc" },
    include: {
      fields: {
        orderBy: { reviewedAt: "asc" },
        select: {
          fieldKey: true,
          verifiedValue: true,
          reviewStatus: true,
          reviewedById: true,
          reviewedAt: true,
        },
      },
      extractionCandidates: {
        where: { OR: [{ documentId: null }, { document: { archivedAt: null } }] },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  const keyToId = new Map(
    Object.entries(INVENTORY_ID_TO_KEY).map(([id, key]) => [key, Number(id)]),
  );
  const verifiedOverrides = new Map(
    (filing?.fields ?? [])
      .filter((f) => f.verifiedValue !== null && ["approved", "edited"].includes(f.reviewStatus))
      .map((f) => [f.fieldKey, f]),
  );

  const baseCandidates = (filing?.extractionCandidates ?? []).map((c) => {
    const ref = (c.sourceReference ?? {}) as Record<string, unknown>;
    const invId =
      typeof ref.inventoryId === "number" ? ref.inventoryId : keyToId.get(c.fieldKey) ?? null;
    return {
      id: c.id,
      inventoryId: invId,
      fieldKey: c.fieldKey,
      value: c.extractedValue,
      rawValue: typeof ref.raw === "string" ? ref.raw : null,
      sourceDocumentId: c.documentId,
      sourceLocation:
        typeof ref.location === "string" ? ref.location : `Page ${c.sourcePage ?? 1}`,
      sourcePage: c.sourcePage,
      method: typeof ref.method === "string" ? ref.method : "unknown",
      financialPeriod: typeof ref.period === "string" ? ref.period : null,
      unit:
        ref.method === "python-v1" || ref.method === "statement-v1"
          ? "inr"
          : typeof ref.unit === "string"
            ? ref.unit
            : null,
      confidence: c.confidenceScore,
      warning: typeof ref.warning === "string" ? ref.warning : null,
      origin:
        ref.origin === "ai_suggestion"
          ? ("ai_suggestion" as const)
          : /ocr/i.test(String(ref.method ?? ""))
            ? ("ocr" as const)
            : ("deterministic" as const),
      reviewStatus:
        c.candidateStatus === "rejected"
          ? ("rejected" as const)
          : ("pending" as const),
    };
  });
  const suppCandidates = await loadSupplementalCandidates(
    prisma,
    companyId,
    financialYear,
    baseCandidates,
  );
  const candidates = [...baseCandidates, ...suppCandidates];

  const values: Record<string, string> = {};
  const corrections = [...verifiedOverrides.values()].map((f) => {
    if (f.verifiedValue !== null) values[f.fieldKey] = f.verifiedValue;
    return {
      fieldKey: f.fieldKey,
      verifiedValue: f.verifiedValue,
      reviewStatus: f.reviewStatus,
      reviewedById: f.reviewedById,
      reviewedAt: f.reviewedAt?.toISOString() ?? null,
    };
  });

  const mapping = buildFieldMappingSnapshot({
    financialYear,
    hasCompletedExtraction: candidates.length > 0,
    candidates,
    values,
  });

  const validation = runValidationEngine({
    companyId: company.id,
    companyCin: company.cin,
    financialYear,
    candidates,
    values,
    documents,
  });

  return { company, documents, masterVersions, filing, candidates, mapping, validation, corrections };
}

export function createCaApprovalRouter(): Router {
  const router = Router();

  // CA / Super Admin queue of filings awaiting final approval (plus recently returned/ready)
  router.get(
    "/ca-review/queue",
    requireAuth,
    requireRoles("ca_partner", "admin"),
    async (_req, res) => {
      try {
        const filings = await prisma.filing.findMany({
          where: {
            formType: "AOC-4",
            archivedAt: null,
            status: { in: ["awaiting_ca_approval", "ready_for_filing", "returned_for_correction"] },
          },
          orderBy: { updatedAt: "desc" },
          include: {
            company: { select: { id: true, name: true, cin: true } },
            checks: { orderBy: { revision: "desc" }, take: 3 },
          },
        });
        const queue = filings.map((f) => {
          const latestEmp = f.checks.find((c) => c.trigger === "employee_approval");
          const latestCa = f.checks.find((c) => c.trigger === "ca_final_approval");
          const latestReturn = f.checks.find((c) => c.trigger === "ca_returned");
          const empSnap = latestEmp?.snapshot as Partial<ImmutableApprovalSnapshot> | undefined;
          return {
            filingId: f.id,
            companyId: f.company.id,
            companyName: f.company.name,
            companyCin: f.company.cin,
            financialYear: f.financialYear,
            status: f.status,
            datasetRevision: f.checks[0]?.revision ?? 0,
            datasetHash: empSnap?.datasetHash ?? null,
            employeeEmail: empSnap?.actorEmail ?? null,
            employeeApprovedAt: empSnap?.approvedAt ?? null,
            caApprovedAt: (latestCa?.snapshot as Partial<ImmutableApprovalSnapshot> | undefined)?.approvedAt ?? null,
            lastReturnRemarks: (latestReturn?.snapshot as { remarks?: string } | undefined)?.remarks ?? null,
          };
        });
        res.json({ queue });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Failed to load CA review queue.",
        });
      }
    },
  );

  // CA views exact immutable dataset approved by employee
  router.get(
    "/companies/:companyId/ca-review",
    requireAuth,
    requireRoles("ca_partner", "admin"),
    companyAccess,
    async (req, res) => {
      try {
        const companyId = String(req.params.companyId);
        const financialYear = String(req.query.financialYear ?? "").trim();
        if (!financialYear || !isFinancialYear(financialYear)) {
          res.status(400).json({ error: "A valid financialYear query parameter is required." });
          return;
        }
        const filing = await prisma.filing.findFirst({
          where: { companyId, formType: "AOC-4", financialYear, archivedAt: null },
          orderBy: { createdAt: "desc" },
          include: { checks: { orderBy: { revision: "desc" } } },
        });
        if (!filing) {
          res.status(404).json({ error: "No active AOC-4 filing found." });
          return;
        }
        const employeeApproval = filing.checks.find((c) => c.trigger === "employee_approval") ?? null;
        const caApproval = filing.checks.find((c) => c.trigger === "ca_final_approval") ?? null;
        const latestReturn = filing.checks.find((c) => c.trigger === "ca_returned") ?? null;
        res.json({
          filingId: filing.id,
          status: filing.status,
          latestRevision: filing.checks[0]?.revision ?? 0,
          employeeApproval,
          caApproval,
          latestReturn,
          history: filing.checks.map((c) => ({
            id: c.id,
            revision: c.revision,
            trigger: c.trigger,
            actorId: c.actorId,
            createdAt: c.createdAt,
          })),
        });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Failed to load CA review details.",
        });
      }
    },
  );

  // CA Final Approve All (distinct authenticated user, exact hash & revision match, revalidated!)
  router.post(
    "/companies/:companyId/ca-final-approve-all",
    requireAuth,
    requireRoles("ca_partner", "admin"),
    companyAccess,
    async (req, res) => {
      try {
        const companyId = String(req.params.companyId);
        const financialYear = String(req.body?.financialYear ?? "").trim();
        const expectedRevision = req.body?.expectedRevision;
        const datasetConfirmed = req.body?.datasetConfirmed === true;
        const notes = typeof req.body?.notes === "string" ? req.body.notes.slice(0, 1000) : undefined;

        if (!financialYear || !isFinancialYear(financialYear)) {
          res.status(400).json({ error: "A valid financialYear is required." });
          return;
        }
        if (!datasetConfirmed) {
          res.status(409).json({ error: "Confirm final review of the complete immutable dataset." });
          return;
        }

        const ctx = await loadCompanyFilingContext(companyId, financialYear);
        if (!ctx || !ctx.filing) {
          res.status(404).json({ error: "No active AOC-4 filing found." });
          return;
        }

        const result = await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM companies WHERE id = ${companyId}::uuid FOR UPDATE`;

          const filing = await tx.filing.findUniqueOrThrow({
            where: { id: ctx.filing!.id },
            include: { checks: { orderBy: { revision: "desc" } } },
          });

          if (filing.status === "ready_for_filing") {
            return { code: 409 as const, error: "Filing is already finally approved (duplicate approval rejected)." };
          }
          if (filing.status !== "awaiting_ca_approval") {
            return { code: 409 as const, error: "Filing must be employee-approved and awaiting CA approval first." };
          }

          const latestEmp = filing.checks.find((c) => c.trigger === "employee_approval");
          if (!latestEmp) {
            return { code: 409 as const, error: "Missing employee approval record." };
          }
          if (!isDistinctApprover(latestEmp.actorId, req.user!.sub)) {
            return {
              code: 403 as const,
              error: "Self-approval is prohibited. CA/Super Admin must be a distinct authenticated user from the employee.",
            };
          }
          if (
            typeof expectedRevision === "number" &&
            filing.checks[0]?.revision !== expectedRevision
          ) {
            return {
              code: 409 as const,
              error: "Stale dataset revision. Refresh the filing before final approval.",
            };
          }

          const empSnap = latestEmp.snapshot as unknown as ImmutableApprovalSnapshot;
          const liveHash = computeDatasetHash({
            companyId: ctx.company.id,
            financialYear,
            formVersion: ctx.mapping.formVersion,
            documents: ctx.documents,
            masterVersions: ctx.masterVersions,
            fields: ctx.mapping.fields.map((f) => ({
              id: f.definition.id,
              status: f.status,
              selectedValue: f.selectedValue,
            })),
            corrections: ctx.corrections,
          });
          if (empSnap.datasetHash && liveHash !== empSnap.datasetHash) {
            return {
              code: 409 as const,
              error: "Dataset changed after employee approval. Fresh employee approval is required before CA final approval.",
            };
          }

          if (ctx.validation.approvalBlocked) {
            return {
              code: 409 as const,
              error: "Validation re-check failed. Resolve blocking issues before final CA approval.",
              validation: ctx.validation,
            };
          }

          const nextRev = (filing.checks[0]?.revision ?? 0) + 1;
          const finalSnap = buildImmutableSnapshot({
            company: ctx.company,
            financialYear,
            revision: nextRev,
            actor: { sub: req.user!.sub, email: req.user!.email },
            notes,
            mapping: ctx.mapping,
            validation: ctx.validation,
            documents: ctx.documents,
            masterVersions: ctx.masterVersions,
            corrections: ctx.corrections,
            employeeApprovalRef: {
              id: latestEmp.id,
              revision: latestEmp.revision,
              actorId: latestEmp.actorId ?? "",
              approvedAt: empSnap.approvedAt,
            },
          });

          const checkRow = await tx.filingCheck.create({
            data: {
              filingId: filing.id,
              revision: nextRev,
              trigger: "ca_final_approval",
              actorId: req.user!.sub,
              automated: [],
              pending: [],
              snapshot: JSON.parse(JSON.stringify(finalSnap)),
            },
          });

          await tx.filing.update({
            where: { id: filing.id },
            data: { status: "ready_for_filing" },
          });

          await tx.auditLog.create({
            data: {
              actorUserId: req.user!.sub,
              action: "filing.ca_final_approved",
              resourceType: "filing",
              resourceId: filing.id,
              details: {
                revision: nextRev,
                datasetHash: finalSnap.datasetHash,
                employeeApprovalId: latestEmp.id,
                financialYear,
              },
            },
          });

          return { code: 200 as const, checkRow, finalSnap };
        });

        if (result.code !== 200) {
          res.status(result.code).json(result);
          return;
        }
        res.json({
          status: "ready_for_filing",
          approval: {
            id: result.checkRow.id,
            revision: result.checkRow.revision,
            datasetHash: result.finalSnap.datasetHash,
            approvedAt: result.finalSnap.approvedAt,
          },
        });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Failed to complete CA final approval.",
        });
      }
    },
  );

  // CA Return for Correction (mandatory remarks + optional field comments, invalidates employee approval)
  router.post(
    "/companies/:companyId/ca-return-for-correction",
    requireAuth,
    requireRoles("ca_partner", "admin"),
    companyAccess,
    async (req, res) => {
      try {
        const companyId = String(req.params.companyId);
        const financialYear = String(req.body?.financialYear ?? "").trim();
        const remarks = String(req.body?.remarks ?? "").trim();
        const fieldComments =
          req.body?.fieldComments && typeof req.body.fieldComments === "object"
            ? (req.body.fieldComments as Record<string, string>)
            : {};

        if (!financialYear || !isFinancialYear(financialYear)) {
          res.status(400).json({ error: "A valid financialYear is required." });
          return;
        }
        if (remarks.length < 5) {
          res.status(400).json({ error: "Mandatory remarks (at least 5 characters) are required when returning a filing." });
          return;
        }

        const returned = await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM companies WHERE id = ${companyId}::uuid FOR UPDATE`;
          const filing = await tx.filing.findFirst({
            where: { companyId, formType: "AOC-4", financialYear, archivedAt: null },
            orderBy: { createdAt: "desc" },
            include: { checks: { orderBy: { revision: "desc" }, take: 1 } },
          });
          if (!filing) return null;

          const nextRev = (filing.checks[0]?.revision ?? 0) + 1;
          const row = await tx.filingCheck.create({
            data: {
              filingId: filing.id,
              revision: nextRev,
              trigger: "ca_returned",
              actorId: req.user!.sub,
              automated: [remarks],
              pending: Object.keys(fieldComments),
              snapshot: JSON.parse(
                JSON.stringify({
                  remarks,
                  fieldComments,
                  returnedById: req.user!.sub,
                  returnedByEmail: req.user!.email,
                  returnedAt: new Date().toISOString(),
                }),
              ),
            },
          });
          await tx.filing.update({
            where: { id: filing.id },
            data: { status: "returned_for_correction" },
          });
          await tx.auditLog.create({
            data: {
              actorUserId: req.user!.sub,
              action: "filing.returned_for_correction",
              resourceType: "filing",
              resourceId: filing.id,
              details: { revision: nextRev, remarks, fieldCommentCount: Object.keys(fieldComments).length },
            },
          });
          return row;
        });

        if (!returned) {
          res.status(404).json({ error: "No active AOC-4 filing found." });
          return;
        }
        res.json({ status: "returned_for_correction", revision: returned.revision });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Failed to return filing for correction.",
        });
      }
    },
  );

  // Read-only approved snapshot handoff for future Playwright automation (NO automation yet)
  router.get(
    "/companies/:companyId/approved-filing-snapshot",
    requireAuth,
    requireRoles("admin", "ca_partner", "ca_associate"),
    companyAccess,
    async (req, res) => {
      res.set("Cache-Control", "no-store");
      try {
        const companyId = String(req.params.companyId);
        const financialYear = String(req.query.financialYear ?? "").trim();
        if (!financialYear || !isFinancialYear(financialYear)) {
          res.status(400).json({ error: "A valid financialYear query parameter is required." });
          return;
        }
        const filing = await prisma.filing.findFirst({
          where: { companyId, formType: "AOC-4", financialYear, archivedAt: null },
          orderBy: { createdAt: "desc" },
          include: { checks: { orderBy: { revision: "desc" } } },
        });
        if (!filing || filing.status !== "ready_for_filing") {
          res.status(409).json({
            error: "Only double-approved filings (ready_for_filing) may be consumed by automation.",
          });
          return;
        }
        const finalApproval = filing.checks.find((c) => c.trigger === "ca_final_approval");
        if (!finalApproval) {
          res.status(409).json({ error: "Missing CA final approval snapshot." });
          return;
        }
        res.json({
          filingId: filing.id,
          status: filing.status,
          automationReady: true,
          revision: finalApproval.revision,
          snapshot: finalApproval.snapshot,
        });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Failed to load approved filing snapshot.",
        });
      }
    },
  );

  return router;
}
