import { Router } from "express";
import { isFinancialYear } from "@mca-autopilot/schemas";
import { prisma } from "../db/prisma.js";
import { companyAccess } from "../middleware/access.js";
import { requireAuth, requireRoles } from "../middleware/auth.js";
import { serverError } from "../middleware/errors.js";
import {
  buildImmutableSnapshot,
  computeDatasetHash,
  isDistinctApprover,
  type ImmutableApprovalSnapshot,
} from "../services/approvalWorkflow.js";
import { loadFilingContext } from "../services/filingContext.js";

type FilingContext = NonNullable<Awaited<ReturnType<typeof loadFilingContext>>>;

/** Why a submitted filing cannot be approved as it stands now. */
function approvalBlockers(ctx: FilingContext, financialYear: string, submittedHash?: string) {
  const liveHash = computeDatasetHash({
    companyId: ctx.company.id,
    financialYear,
    formVersion: ctx.mapping.formVersion,
    documents: ctx.documents,
    masterVersions: ctx.masterVersions,
    fields: ctx.mapping.fields.map((f) => ({ id: f.definition.id, status: f.status, selectedValue: f.selectedValue })),
    corrections: ctx.corrections,
  });
  if (submittedHash !== liveHash) return ["The filing changed after it was submitted. Return it so the employee can submit it again."];
  if (!ctx.validation.approvalBlocked) return [];
  return [...new Set(ctx.validation.issues.filter((i) => !["warning", "info"].includes(i.severity)).map((i) => i.reason))];
}

async function blockersFor(filing: { id: string; companyId: string; financialYear: string; status: string }) {
  if (filing.status !== "awaiting_ca_approval") return [];
  const [ctx, submitted] = await Promise.all([
    loadFilingContext(filing.companyId, filing.financialYear),
    prisma.filingCheck.findFirst({
      where: { filingId: filing.id, trigger: "employee_approval" },
      orderBy: { revision: "desc" },
      select: { snapshot: true },
    }),
  ]);
  return ctx ? approvalBlockers(ctx, filing.financialYear, (submitted?.snapshot as { datasetHash?: string } | null)?.datasetHash) : [];
}

/** CA approvals, newest first. Any later check row means the filing changed, so that approval no longer stands. */
function caApprovals<T extends { revision: number; trigger: string; createdAt: Date }>(newestFirst: T[]) {
  return newestFirst.flatMap((check, i) =>
    check.trigger === "ca_final_approval"
      ? [{ ...check, invalidatedAt: newestFirst[i - 1]?.createdAt ?? null }]
      : [],
  );
}

export function createCaApprovalRouter(): Router {
  const router = Router();

  // CA / Super Admin queue of filings awaiting final approval (plus recently returned/ready)
  router.get(
    "/ca-review/queue",
    requireAuth,
    requireRoles("ca_partner", "admin"),
    async (req, res) => {
      try {
        const { role, sub } = req.user!;
        const filings = await prisma.filing.findMany({
          where: {
            formType: "AOC-4",
            archivedAt: null,
            company: { archivedAt: null, ...(role === "admin" ? {} : { access: { some: { userId: sub } } }) },
            OR: [
              { status: { in: ["awaiting_ca_approval", "ready_for_filing", "returned_for_correction"] } },
              { checks: { some: { trigger: "ca_final_approval" } } },
            ],
          },
          orderBy: { updatedAt: "desc" },
          include: {
            company: { select: { id: true, name: true, cin: true } },
            checks: {
              orderBy: { revision: "desc" },
              select: { revision: true, trigger: true, createdAt: true, automated: true, actor: { select: { email: true } } },
            },
          },
        });
        const blockers = await Promise.all(filings.map(blockersFor));
        const queue = filings.map((f, i) => {
          const latestEmp = f.checks.find((c) => c.trigger === "employee_approval");
          const latestCa = f.checks.find((c) => c.trigger === "ca_final_approval");
          const latestReturn = f.checks.find((c) => c.trigger === "ca_returned");
          return {
            filingId: f.id,
            companyId: f.company.id,
            companyName: f.company.name,
            companyCin: f.company.cin,
            financialYear: f.financialYear,
            status: f.status,
            datasetRevision: f.checks[0]?.revision ?? 0,
            employeeEmail: latestEmp?.actor?.email ?? null,
            employeeApprovedAt: latestEmp?.createdAt ?? null,
            caApprovedAt: latestCa?.createdAt ?? null,
            lastReturnRemarks: (latestReturn?.automated as string[] | undefined)?.[0] ?? null,
            blockers: blockers[i],
            approvals: caApprovals(f.checks).map((c) => ({
              revision: c.revision,
              approvedAt: c.createdAt,
              approvedBy: c.actor?.email ?? "",
              invalidatedAt: c.invalidatedAt,
            })),
          };
        });
        res.json({ queue });
      } catch (err) {
        serverError(res, err, "Failed to load CA review queue.");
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
          blockers: await blockersFor(filing),
          employeeApproval,
          caApproval,
          approvals: caApprovals(filing.checks),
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
        serverError(res, err, "Failed to load CA review details.");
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

        const ctx = await loadFilingContext(companyId, financialYear);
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
          const blockers = approvalBlockers(ctx, financialYear, empSnap.datasetHash);
          if (blockers.length) return { code: 409 as const, error: blockers.join(" ") };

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
        serverError(res, err, "Failed to complete CA final approval.");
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
          if (filing.status !== "awaiting_ca_approval") return "not waiting" as const;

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
        if (returned === "not waiting") {
          res.status(409).json({ error: "This filing is not waiting for approval. Reload it." });
          return;
        }
        res.json({ status: "returned_for_correction", revision: returned.revision });
      } catch (err) {
        serverError(res, err, "Failed to return filing for correction.");
      }
    },
  );

  // The approved dataset, read by the Chrome extension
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
            error: "This filing does not have final CA approval yet.",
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
        serverError(res, err, "Failed to load approved filing snapshot.");
      }
    },
  );

  return router;
}
