import { Router } from "express";
import { isFinancialYear } from "@mca-autopilot/schemas";
import { prisma } from "../db/prisma.js";
import { companyAccess } from "../middleware/access.js";
import { requireAuth, requireRoles } from "../middleware/auth.js";
import { buildAocCoverageReport, INVENTORY_ID_TO_KEY } from "../services/aocCoverage.js";
import { buildFieldMappingSnapshot } from "../services/aocMappingEngine.js";
import {
  buildImmutableSnapshot,
  hasUnacknowledgedWarnings,
  invalidateFilingApprovals,
  loadSupplementalCandidates,
} from "../services/approvalWorkflow.js";
import { runCrossDocumentIntelligence } from "../services/crossDocumentIntelligence.js";
import { runValidationEngine } from "../services/validationEngine.js";

export function createCoverageRouter(): Router {
  const router = Router();

  router.get(
    "/companies/:companyId/aoc-coverage",
    requireAuth,
    requireRoles("admin", "ca_partner", "ca_associate", "reviewer"),
    companyAccess,
    async (req, res) => {
      try {
        const companyId = String(req.params.companyId);
        const financialYear = String(req.query.financialYear ?? "").trim();

        if (!financialYear || !isFinancialYear(financialYear)) {
          res.status(400).json({
            error: "A valid financialYear query parameter is required (e.g. 2025-26).",
          });
          return;
        }

        const company = await prisma.company.findUnique({
          where: { id: companyId },
          select: { id: true, name: true, cin: true },
        });
        if (!company) {
          res.status(404).json({ error: `Company ${companyId} not found.` });
          return;
        }

        const documents = await prisma.document.findMany({
          where: {
            companyId,
            archivedAt: null,
            OR: [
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
          select: { id: true, filename:true, processingStatus: true },
        });

        const hasCompletedExtraction = documents.some((d) =>
          ["awaiting_review", "verified", "ocr_completed", "extraction_completed"].includes(
            d.processingStatus,
          ),
        );

        const filing = await prisma.filing.findFirst({
          where: {
            companyId,
            formType: "AOC-4",
            financialYear,
            archivedAt: null,
          },
          orderBy: { createdAt: "desc" },
          include: {
            fields: {
              select: {
                fieldKey: true,
                verifiedValue: true,
                reviewStatus: true,
                validationStatus: true,
                validationMessage: true,
              },
            },
            extractionCandidates: {
              where: { OR: [{ documentId: null }, { document: { archivedAt: null } }] },
              orderBy: { createdAt: "desc" },
              include: {
                document: { select: { id: true, filename: true } },
              },
            },
          },
        });

        const companyFacts = await prisma.companyFact.findMany({
          where: {
            companyId,
            isCurrent: true,
            OR: [{ financialYear: null }, { financialYear }],
          },
          include: {
            sourceDocument: { select: { id: true, filename: true } },
          },
        });

        // Reuse the same supplemental source rows as the full mapping view.
        const inventoryByKey = new Map(Object.entries(INVENTORY_ID_TO_KEY).map(([id,key])=>[key,Number(id)]));
        const primary = (filing?.extractionCandidates ?? []).map(c=>{
          const ref = c.sourceReference as {inventoryId?:number; period?:string} | null;
          return {
            inventoryId:ref?.inventoryId ?? inventoryByKey.get(c.fieldKey),
            value:c.extractedValue, financialPeriod:ref?.period ?? financialYear,
            reviewStatus:c.candidateStatus === "rejected" ? "rejected" as const : "pending" as const,
            sourceLocation:"", fieldKey:c.fieldKey, method:"stored",
          };
        });
        const support = filing ? await loadSupplementalCandidates(prisma,companyId,financialYear,primary,filing.id) : [];
        const files = new Map(documents.map(d=>[d.id,d.filename]));
        const report = buildAocCoverageReport({
          company,
          financialYear,
          filing: filing
            ? {
                id: filing.id,
                formType: filing.formType,
                formVersion: filing.formVersion,
                financialYear: filing.financialYear,
                status: filing.status,
              }
            : null,
          documentCount: documents.length,
          hasCompletedExtraction,
          candidates: [
            ...support.filter(c=>c.sourceDocumentId && files.has(c.sourceDocumentId)
              && (!c.financialPeriod || c.financialPeriod===financialYear)).map((c,i)=>({
                id:"support-"+i, fieldKey:"inventory"+c.inventoryId,
                documentId:c.sourceDocumentId??null,documentName:files.get(c.sourceDocumentId!)??null,
                extractedValue:c.value??null,sourcePage:c.sourcePage??null,
                sourceReference:{inventoryId:c.inventoryId,location:c.sourceLocation,snippet:c.warning??null},
                candidateStatus:"pending",
            })),
            ...(filing?.extractionCandidates ?? []).map((c) => ({
            id: c.id,
            fieldKey: c.fieldKey,
            documentId: c.document?.id ?? c.documentId,
            documentName: c.document?.filename ?? null,
            extractedValue: c.extractedValue,
            sourcePage: c.sourcePage,
            sourceReference:
              c.sourceReference && typeof c.sourceReference === "object"
                ? (c.sourceReference as Record<string, unknown>)
                : null,
            candidateStatus: c.candidateStatus,
          }))],
          filingFields: filing?.fields ?? [],
          companyFacts: companyFacts.map((f) => ({
            factKey: f.factKey,
            factValue: f.factValue,
            sourceDocumentId: f.sourceDocumentId,
            sourceDocumentName: f.sourceDocument?.filename ?? null,
            sourcePage: f.sourcePage,
            financialYear: f.financialYear,
          })),
        });

        res.json(report);
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Failed to compute AOC-4 coverage.",
        });
      }
    },
  );

  router.get(
    "/companies/:companyId/aoc-mapping",
    requireAuth,
    requireRoles("admin", "ca_partner", "ca_associate", "reviewer"),
    companyAccess,
    async (req, res) => {
      try {
        const companyId = String(req.params.companyId);
        const financialYear = String(req.query.financialYear ?? "").trim();
        if (!financialYear || !isFinancialYear(financialYear)) {
          res.status(400).json({
            error: "A valid financialYear query parameter is required (e.g. 2025-26).",
          });
          return;
        }
        const company = await prisma.company.findUnique({
          where: { id: companyId },
          select: { cin: true },
        });
        if (!company) {
          res.status(404).json({ error: `Company ${companyId} not found.` });
          return;
        }
        const filing = await prisma.filing.findFirst({
          where: { companyId, formType: "AOC-4", financialYear, archivedAt: null },
          orderBy: { createdAt: "desc" },
          include: {
            extractionCandidates: {
              where: { OR: [{ documentId: null }, { document: { archivedAt: null } }] },
              orderBy: { createdAt: "desc" },
            },
          },
        });
        const keyToId = new Map(
          Object.entries(INVENTORY_ID_TO_KEY).map(([id, key]) => [key, Number(id)]),
        );
        const baseCandidates = (filing?.extractionCandidates ?? []).map((c) => {
          const ref = (c.sourceReference ?? {}) as Record<string, unknown>;
          const invId =
            typeof ref.inventoryId === "number"
              ? ref.inventoryId
              : keyToId.get(c.fieldKey) ?? null;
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
            // Values produced by python-v1/statement-v1 are already normalized to INR;
            // avoid double-multiplying legacy rows that stored the original source unit in ref.unit.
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
        const mappedCandidates = [...baseCandidates, ...suppCandidates];
        const snapshot = buildFieldMappingSnapshot({
          financialYear,
          hasCompletedExtraction: Boolean(mappedCandidates.length),
          candidates: mappedCandidates,
        });
        const crossDocumentReport = runCrossDocumentIntelligence({
          companyCin: company.cin,
          financialYear,
          candidates: mappedCandidates,
        });
        res.json({ ...snapshot, crossDocumentReport });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Failed to build AOC-4 mapping snapshot.",
        });
      }
    },
  );

  async function loadScopedValidationContext(companyId: string, financialYear: string) {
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
    const filing = await prisma.filing.findFirst({
      where: { companyId, formType: "AOC-4", financialYear, archivedAt: null },
      orderBy: { createdAt: "desc" },
      include: {
        fields: {
          select: {
            id: true,
            fieldKey: true,
            verifiedValue: true,
            reviewStatus: true,
            validationStatus: true,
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
        typeof ref.inventoryId === "number"
          ? ref.inventoryId
          : keyToId.get(c.fieldKey) ?? null;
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
            : verifiedOverrides.has(c.fieldKey)
              ? ("edited" as const)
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
    for (const [k, f] of verifiedOverrides.entries()) {
      if (f.verifiedValue !== null) values[k] = f.verifiedValue;
    }
    return { company, documents, filing, candidates, values, verifiedOverrides };
  }

  router.get(
    "/companies/:companyId/aoc-validation",
    requireAuth,
    requireRoles("admin", "ca_partner", "ca_associate", "reviewer"),
    companyAccess,
    async (req, res) => {
      try {
        const companyId = String(req.params.companyId);
        const financialYear = String(req.query.financialYear ?? "").trim();
        if (!financialYear || !isFinancialYear(financialYear)) {
          res.status(400).json({
            error: "A valid financialYear query parameter is required (e.g. 2025-26).",
          });
          return;
        }
        const ctx = await loadScopedValidationContext(companyId, financialYear);
        if (!ctx) {
          res.status(404).json({ error: `Company ${companyId} not found.` });
          return;
        }
        const report = runValidationEngine({
          companyId: ctx.company.id,
          companyCin: ctx.company.cin,
          financialYear,
          candidates: ctx.candidates,
          values: ctx.values,
          documents: ctx.documents,
        });
        res.json(report);
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Failed to run AOC-4 validation.",
        });
      }
    },
  );

  router.get(
    "/companies/:companyId/employee-approval-status",
    requireAuth,
    requireRoles("admin", "ca_partner", "ca_associate", "reviewer"),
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
          select: { id: true, status: true },
        });
        if (!filing) {
          res.json({ filingId: null, status: "not_started", latestEmployeeApproval: null });
          return;
        }
        const latest = await prisma.filingCheck.findFirst({
          where: { filingId: filing.id, trigger: "employee_approval" },
          orderBy: { revision: "desc" },
          select: { id: true, revision: true, actorId: true, createdAt: true },
        });
        const latestReturn = await prisma.filingCheck.findFirst({
          where: { filingId: filing.id, trigger: "ca_returned" },
          orderBy: { revision: "desc" },
          select: { id: true, revision: true, snapshot: true, createdAt: true },
        });
        const latestCheck = await prisma.filingCheck.findFirst({
          where: { filingId: filing.id },
          orderBy: { revision: "desc" },
          select: { revision: true },
        });
        res.json({
          filingId: filing.id,
          status: filing.status,
          latestRevision: latestCheck?.revision ?? 0,
          latestEmployeeApproval: latest,
          latestReturn,
        });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Failed to load approval status.",
        });
      }
    },
  );

  router.patch(
    "/companies/:companyId/aoc-fields/:fieldKey/correct",
    requireAuth,
    requireRoles("admin", "ca_partner", "ca_associate"),
    companyAccess,
    async (req, res) => {
      try {
        const companyId = String(req.params.companyId);
        const fieldKey = String(req.params.fieldKey).trim();
        const financialYear = String(req.body?.financialYear ?? "").trim();
        const correctedValue = String(req.body?.value ?? "").trim();
        const fieldLabel = String(req.body?.fieldLabel ?? fieldKey).trim();
        const section = String(req.body?.section ?? "AOC-4").trim();

        if (!financialYear || !isFinancialYear(financialYear) || !fieldKey) {
          res.status(400).json({ error: "financialYear and fieldKey are required." });
          return;
        }

        const updated = await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM companies WHERE id = ${companyId}::uuid FOR UPDATE`;
          let filing = await tx.filing.findFirst({
            where: { companyId, formType: "AOC-4", financialYear, archivedAt: null },
            orderBy: { createdAt: "desc" },
          });
          if (!filing) {
            filing = await tx.filing.create({
              data: {
                companyId,
                formType: "AOC-4",
                formVersion: "v3-2025.07",
                financialYear,
                status: "in_review",
              },
            });
          }
          // Preserve all original ExtractionCandidate rows; store correction on FilingField only.
          const field = await tx.filingField.upsert({
            where: { filingId_fieldKey: { filingId: filing.id, fieldKey } },
            update: {
              verifiedValue: correctedValue,
              reviewStatus: "edited",
              validationStatus: "valid",
              validationMessage: "Employee manual correction recorded; original evidence preserved.",
              reviewedById: req.user!.sub,
              reviewedAt: new Date(),
            },
            create: {
              companyId,
              filingId: filing.id,
              fieldKey,
              fieldLabel,
              section,
              dataType: "text",
              verifiedValue: correctedValue,
              reviewStatus: "edited",
              validationStatus: "valid",
              validationMessage: "Employee manual entry recorded; pending CA review.",
              reviewedById: req.user!.sub,
              reviewedAt: new Date(),
            },
          });
          if (
            filing.status === "awaiting_ca_approval" ||
            filing.status === "ready_for_filing"
          ) {
            await invalidateFilingApprovals(
              tx,
              filing.id,
              req.user!.sub,
              `Field "${fieldKey}" corrected by employee after approval.`,
            );
          }
          await tx.auditLog.create({
            data: {
              actorUserId: req.user!.sub,
              action: "field.employee_corrected",
              resourceType: "filing_field",
              resourceId: field.id,
              details: { companyId, filingId: filing.id, financialYear, fieldKey, correctedValue },
            },
          });
          return field;
        });

        res.json({ field: updated });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Failed to save field correction.",
        });
      }
    },
  );

  router.post(
    "/companies/:companyId/employee-approve-all",
    requireAuth,
    requireRoles("admin", "ca_partner", "ca_associate"),
    companyAccess,
    async (req, res) => {
      try {
        const companyId = String(req.params.companyId);
        const financialYear = String(req.body?.financialYear ?? "").trim();
        const datasetConfirmed = req.body?.datasetConfirmed === true;
        const warningsAcknowledged = req.body?.warningsAcknowledged === true;
        const expectedRevision = req.body?.expectedRevision;
        const notes = typeof req.body?.notes === "string" ? req.body.notes.slice(0, 1000) : "";

        if (!financialYear || !isFinancialYear(financialYear)) {
          res.status(400).json({ error: "A valid financialYear is required." });
          return;
        }
        if (!datasetConfirmed) {
          res.status(409).json({
            error: "Confirm that the complete dataset and source evidence have been reviewed.",
          });
          return;
        }

        const ctx = await loadScopedValidationContext(companyId, financialYear);
        if (!ctx || !ctx.filing) {
          res.status(404).json({ error: "No active AOC-4 filing found for this company and financial year." });
          return;
        }
        const report = runValidationEngine({
          companyId: ctx.company.id,
          companyCin: ctx.company.cin,
          financialYear,
          candidates: ctx.candidates,
          values: ctx.values,
          documents: ctx.documents,
        });
        if (report.approvalBlocked) {
          res.status(409).json({
            error: "Cannot forward to CA while blocking errors, missing mandatory fields, conflicts, or required conditionals remain unresolved.",
            validation: report,
          });
          return;
        }
        if (hasUnacknowledgedWarnings(report) && !warningsAcknowledged) {
          res.status(409).json({
            error: "Acknowledge active validation warnings and uncertain values before forwarding to CA.",
            validation: report,
          });
          return;
        }

        const mapping = buildFieldMappingSnapshot({
          financialYear,
          hasCompletedExtraction: ctx.candidates.length > 0,
          candidates: ctx.candidates,
        });
        const masterVersions = await prisma.masterVersion.findMany({
          where: { companyId, status: "verified" },
          select: { id: true, kind: true, recordKey: true, version: true, data: true },
          orderBy: { recordKey: "asc" },
        });
        const corrections = [...ctx.verifiedOverrides.values()].map((f) => ({
          fieldKey: f.fieldKey,
          verifiedValue: f.verifiedValue,
          reviewStatus: f.reviewStatus,
          reviewedById: f.reviewedById,
          reviewedAt: f.reviewedAt?.toISOString() ?? null,
        }));

        const saved = await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM companies WHERE id = ${companyId}::uuid FOR UPDATE`;
          const liveFiling = await tx.filing.findUniqueOrThrow({
            where: { id: ctx.filing!.id },
            include: { checks: { orderBy: { revision: "desc" }, take: 1 } },
          });
          if (liveFiling.status === "awaiting_ca_approval") {
            return { conflict: "Filing is already forwarded to CA (duplicate approval rejected)." };
          }
          if (
            typeof expectedRevision === "number" &&
            (liveFiling.checks[0]?.revision ?? 0) !== expectedRevision
          ) {
            return { conflict: "Stale dataset revision. Refresh and review again before approving." };
          }
          const revision = (liveFiling.checks[0]?.revision ?? 0) + 1;
          const fullSnap = buildImmutableSnapshot({
            company: ctx.company,
            financialYear,
            revision,
            actor: { sub: req.user!.sub, email: req.user!.email },
            notes,
            warningsAcknowledged,
            mapping,
            validation: report,
            documents: ctx.documents.map((d) => ({
              id: d.id,
              filename: d.filename,
              sha256Checksum: d.sha256Checksum,
              processingStatus: d.processingStatus,
              scanStatus: d.scanStatus,
            })),
            masterVersions,
            corrections,
          });
          const checkRow = await tx.filingCheck.create({
            data: {
              filingId: ctx.filing!.id,
              revision,
              trigger: "employee_approval",
              actorId: req.user!.sub,
              automated: [],
              pending: [],
              snapshot: JSON.parse(JSON.stringify(fullSnap)),
            },
          });
          await tx.filing.update({
            where: { id: ctx.filing!.id },
            data: { status: "awaiting_ca_approval" },
          });
          await tx.auditLog.create({
            data: {
              actorUserId: req.user!.sub,
              action: "filing.employee_approved",
              resourceType: "filing",
              resourceId: ctx.filing!.id,
              details: {
                revision,
                datasetHash: fullSnap.datasetHash,
                financialYear,
                actorEmail: req.user!.email,
              },
            },
          });
          return { checkRow, fullSnap };
        });

        if ("conflict" in saved) {
          res.status(409).json({ error: saved.conflict });
          return;
        }

        res.json({
          status: "awaiting_ca_approval",
          approval: {
            id: saved.checkRow.id,
            revision: saved.checkRow.revision,
            datasetHash: saved.fullSnap.datasetHash,
            actorId: saved.checkRow.actorId,
            createdAt: saved.checkRow.createdAt,
          },
          validation: report,
        });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Failed to complete employee batch approval.",
        });
      }
    },
  );

  return router;
}
