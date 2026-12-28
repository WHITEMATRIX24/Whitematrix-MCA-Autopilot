import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { MappingCandidateInput, MappingSnapshot } from "./aocMappingEngine.js";
import type { ValidationReport } from "./validationEngine.js";

/**
 * Shared Phase 7 & 8 Approval Workflow helpers.
 * - Produces deterministic, canonical SHA-256 dataset hashes for immutable snapshots.
 * - Serializes edits/approvals via company-level row lock in Postgres transactions.
 * - Enforces invalidation of BOTH employee and CA approvals on any subsequent change.
 */

export interface ImmutableApprovalSnapshot {
  companyId: string;
  companyName: string;
  companyCin: string;
  financialYear: string;
  formType: "AOC-4";
  formVersion: string;
  datasetRevision: number;
  datasetHash: string;
  actorId: string;
  actorEmail: string;
  approvedAt: string;
  notes?: string;
  warningsAcknowledged?: boolean;
  employeeApprovalId?: string;
  employeeApprovalRevision?: number;
  employeeActorId?: string;
  employeeApprovedAt?: string;
  documents: Array<{
    id: string;
    filename: string;
    sha256Checksum: string;
    processingStatus: string;
    scanStatus: string;
  }>;
  masterVersions: Array<{
    id: string;
    kind: string;
    recordKey: string;
    version: number;
    data: unknown;
  }>;
  fields: Array<{
    id: number;
    section: string;
    label: string;
    status: string;
    selectedValue: string | null;
    candidates: MappingCandidateInput[];
    warnings: string[];
  }>;
  corrections: Array<{
    fieldKey: string;
    verifiedValue: string | null;
    reviewStatus: string;
    reviewedById: string | null;
    reviewedAt: string | null;
  }>;
  validationSummary: ValidationReport["severityCounts"];
  validationIssues: ValidationReport["issues"];
  checksSummary: ValidationReport["checksSummary"];
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

export function computeDatasetHash(input: {
  companyId: string;
  financialYear: string;
  formVersion: string;
  documents: Array<{ id: string; sha256Checksum: string }>;
  masterVersions: Array<{ id: string; version: number }>;
  fields: Array<{ id: number; selectedValue: string | null; status: string }>;
  corrections: Array<{ fieldKey: string; verifiedValue: string | null }>;
}): string {
  const payload = {
    companyId: input.companyId,
    financialYear: input.financialYear,
    formVersion: input.formVersion,
    documents: [...input.documents]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((d) => ({ id: d.id, sha256: d.sha256Checksum })),
    masterVersions: [...input.masterVersions]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((m) => ({ id: m.id, version: m.version })),
    fields: [...input.fields]
      .sort((a, b) => a.id - b.id)
      .map((f) => ({ id: f.id, status: f.status, value: f.selectedValue })),
    corrections: [...input.corrections]
      .sort((a, b) => a.fieldKey.localeCompare(b.fieldKey))
      .map((c) => ({ k: c.fieldKey, v: c.verifiedValue })),
  };
  return createHash("sha256").update(stableStringify(payload)).digest("hex");
}

export function buildImmutableSnapshot(params: {
  company: { id: string; name: string; cin: string };
  financialYear: string;
  revision: number;
  actor: { sub: string; email: string };
  notes?: string;
  warningsAcknowledged?: boolean;
  mapping: MappingSnapshot;
  validation: ValidationReport;
  documents: ImmutableApprovalSnapshot["documents"];
  masterVersions: ImmutableApprovalSnapshot["masterVersions"];
  corrections: ImmutableApprovalSnapshot["corrections"];
  employeeApprovalRef?: {
    id: string;
    revision: number;
    actorId: string;
    approvedAt: string;
  };
}): ImmutableApprovalSnapshot {
  const fields = params.mapping.fields.map((f) => ({
    id: f.definition.id,
    section: f.definition.section,
    label: f.definition.label,
    status: f.status,
    selectedValue: f.selectedValue,
    candidates: f.candidates,
    warnings: f.warnings,
  }));

  const datasetHash = computeDatasetHash({
    companyId: params.company.id,
    financialYear: params.financialYear,
    formVersion: params.mapping.formVersion,
    documents: params.documents,
    masterVersions: params.masterVersions,
    fields,
    corrections: params.corrections,
  });

  return {
    companyId: params.company.id,
    companyName: params.company.name,
    companyCin: params.company.cin,
    financialYear: params.financialYear,
    formType: "AOC-4",
    formVersion: params.mapping.formVersion,
    datasetRevision: params.revision,
    datasetHash,
    actorId: params.actor.sub,
    actorEmail: params.actor.email,
    approvedAt: new Date().toISOString(),
    ...(params.notes ? { notes: params.notes } : {}),
    ...(params.warningsAcknowledged !== undefined
      ? { warningsAcknowledged: params.warningsAcknowledged }
      : {}),
    ...(params.employeeApprovalRef
      ? {
          employeeApprovalId: params.employeeApprovalRef.id,
          employeeApprovalRevision: params.employeeApprovalRef.revision,
          employeeActorId: params.employeeApprovalRef.actorId,
          employeeApprovedAt: params.employeeApprovalRef.approvedAt,
        }
      : {}),
    documents: params.documents,
    masterVersions: params.masterVersions,
    fields,
    corrections: params.corrections,
    validationSummary: params.validation.severityCounts,
    validationIssues: params.validation.issues,
    checksSummary: params.validation.checksSummary,
  };
}

export async function invalidateFilingApprovals(
  tx: Prisma.TransactionClient,
  filingId: string,
  actorId: string,
  reason: string,
): Promise<void> {
  const last = await tx.filingCheck.findFirst({
    where: { filingId },
    orderBy: { revision: "desc" },
  });
  await tx.filingCheck.create({
    data: {
      filingId,
      revision: (last?.revision ?? 0) + 1,
      trigger: "approval_invalidated",
      actorId,
      automated: [reason],
      pending: [],
      snapshot: { invalidatedReason: reason, invalidatedAt: new Date().toISOString() },
    },
  });
  await tx.filing.update({
    where: { id: filingId },
    data: { status: "in_review" },
  });
  await tx.auditLog.create({
    data: {
      actorUserId: actorId,
      action: "approval.invalidated",
      resourceType: "filing",
      resourceId: filingId,
      details: { reason },
    },
  });
}

export function isDistinctApprover(
  employeeActorId: string | null | undefined,
  caActorId: string,
): boolean {
  if (!employeeActorId) return false;
  return employeeActorId !== caActorId;
}

export function hasUnacknowledgedWarnings(report: ValidationReport): boolean {
  return (report.severityCounts.warning ?? 0) > 0;
}

/**
 * Load supplemental inventory-mapped rows stored in completed processing jobs
 * (`resultSummary.mapping.supplemental`) so all
 * extracted AOC-4 fields appear consistently across mapping, coverage, validation,
 * employee review, and CA review.
 */
export async function loadSupplementalCandidates(
  db: { processingJob: Prisma.TransactionClient["processingJob"] },
  companyId: string,
  financialYear: string,
  existing: MappingCandidateInput[],
  filingId?:string,
): Promise<MappingCandidateInput[]> {
  const jobs = await db.processingJob.findMany({
    where: {
      companyId,
      status: "completed",
      ...(filingId ? {filingId}:{}),
      document: {
        archivedAt: null,
        yearLabel: financialYear,
        scanStatus: "clean",
      },
    },
    orderBy: { createdAt: "desc" },
    select: { documentId: true, resultSummary: true, document: {select:{docType:true}} },
  });

  const seen = new Set(
    existing.map((c) => `${c.inventoryId ?? ""}|${c.sourceLocation}|${c.value ?? ""}`),
  );
  const out: MappingCandidateInput[] = [];
  const filed: MappingCandidateInput[] = [];
  const seenReferences = new Set<string>();

  for (const job of jobs) {
    const isReference = job.document?.docType === "signed_reference";
    if (isReference) {
      if (!job.documentId || seenReferences.has(job.documentId)) continue;
      seenReferences.add(job.documentId);
    }
    const summary = job.resultSummary as {
      mapping?: {
        supplemental?: Array<{
          field?: string;
          label?: string;
          raw?: string;
          value?: string;
          page?: number;
          location?: string;
          unit?: string | null;
          sourceUnit?: string | null;
          period?: string | null;
          inventoryId?: number;
          warning?: string;
          origin?: string;
        }>;
      };
    } | null;

    for (const r of summary?.mapping?.supplemental ?? []) {
      if (!r.inventoryId || r.value === undefined || r.value === null) continue;
      if (isReference ? r.origin !== "filed" || r.period !== financialYear : r.origin === "filed") continue;
      const loc = r.location ?? `Page ${r.page ?? 1}`;
      const val = String(r.value);
      const sig = `${r.inventoryId}|${loc}|${val}${isReference ? "|" + job.documentId : ""}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      const origin: MappingCandidateInput["origin"] =
        r.origin === "scan"
          ? "ocr"
          : r.origin === "word"
            ? "word"
            : r.origin === "statement"
              ? "statement"
              : "deterministic";
      const candidates = isReference ? filed : out;
      candidates.push({
        inventoryId: r.inventoryId,
        fieldKey: r.field ?? `inventory${r.inventoryId}`,
        value: val,
        rawValue: r.raw !== undefined ? String(r.raw) : null,
        sourceDocumentId: job.documentId,
        sourceLocation: loc,
        sourcePage: r.page ?? 1,
        method: r.origin ? `${r.origin}-v1` : "python-v1",
        financialPeriod: r.period ?? financialYear,
        unit:
          r.origin === "statement" || r.sourceUnit
            ? "inr"
            : r.unit ?? null,
        confidence: r.origin === "scan" ? 0.65 : 0.9,
        warning: r.warning ?? null,
        origin,
        reviewStatus: "pending",
      });
    }
  }

  const primaryIds = new Set([...existing, ...out]
    .filter(c=>c.reviewStatus!=="rejected" && c.value?.trim() &&
      (!c.financialPeriod || c.financialPeriod===financialYear))
    .map(c=>c.inventoryId));
  return [...out,...filed.filter(c=>!primaryIds.has(c.inventoryId))];
}
