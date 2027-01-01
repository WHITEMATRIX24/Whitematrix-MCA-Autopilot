import { prisma } from "../db/prisma.js";
import { INVENTORY_ID_TO_KEY } from "./aocCoverage.js";
import { buildFieldMappingSnapshot } from "./aocMappingEngine.js";
import { loadSupplementalCandidates } from "./approvalWorkflow.js";
import { runValidationEngine } from "./validationEngine.js";

/** Everything one AOC-4 filing holds now. Submitting and approving hash this, so both must read it here. */
export async function loadFilingContext(companyId: string, financialYear: string) {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { id: true, name: true, cin: true },
  });
  if (!company) return null;
  const active = { companyId, formType: "AOC-4", financialYear, archivedAt: null };

  const documents = await prisma.document.findMany({
    where: {
      companyId,
      archivedAt: null,
      OR: [
        { yearLabel: financialYear },
        { ocrMetadata: { path: ["financialYear"], equals: financialYear } },
        { filingLinks: { some: { filing: active } } },
      ],
    },
    select: {
      id: true, filename: true, fileType: true, processingStatus: true, scanStatus: true, docType: true, sha256Checksum: true,
    },
  });
  const masterVersions = await prisma.masterVersion.findMany({
    where: { companyId, status: "verified" },
    select: { id: true, kind: true, recordKey: true, version: true, data: true },
    orderBy: { recordKey: "asc" },
  });
  const filing = await prisma.filing.findFirst({
    where: active,
    orderBy: { createdAt: "desc" },
    include: {
      fields: {
        // Oldest first: when two keys address one field, the latest review wins.
        orderBy: { reviewedAt: "asc" },
        select: { fieldKey: true, verifiedValue: true, reviewStatus: true, reviewedById: true, reviewedAt: true },
      },
      extractionCandidates: {
        where: { OR: [{ documentId: null }, { document: { archivedAt: null } }] },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  const keyToId = new Map(Object.entries(INVENTORY_ID_TO_KEY).map(([id, key]) => [key, Number(id)]));
  const found = (filing?.extractionCandidates ?? []).map((c) => {
    const ref = (c.sourceReference ?? {}) as Record<string, unknown>;
    const text = (key: string) => (typeof ref[key] === "string" ? (ref[key] as string) : null);
    return {
      id: c.id,
      inventoryId: typeof ref.inventoryId === "number" ? ref.inventoryId : keyToId.get(c.fieldKey) ?? null,
      fieldKey: c.fieldKey,
      value: c.extractedValue,
      rawValue: text("raw"),
      sourceDocumentId: c.documentId,
      sourceLocation: text("location") ?? `Page ${c.sourcePage ?? 1}`,
      sourcePage: c.sourcePage,
      method: text("method") ?? "unknown",
      financialPeriod: text("period"),
      // The Python reader already converts to rupees; never scale its values again.
      unit: ref.method === "python-v1" || ref.method === "statement-v1" ? "inr" : text("unit"),
      confidence: c.confidenceScore,
      warning: text("warning"),
      origin:
        ref.origin === "ai_suggestion" ? ("ai_suggestion" as const)
        : /ocr/i.test(String(ref.method ?? "")) ? ("ocr" as const)
        : ("deterministic" as const),
      reviewStatus: c.candidateStatus === "rejected" ? ("rejected" as const) : ("pending" as const),
    };
  });
  const candidates = [...found, ...(await loadSupplementalCandidates(prisma, companyId, financialYear, found))];

  const corrections = (filing?.fields ?? [])
    .filter((f) => f.verifiedValue !== null && ["approved", "edited"].includes(f.reviewStatus))
    .map((f) => ({ ...f, reviewedAt: f.reviewedAt?.toISOString() ?? null }));
  const values = Object.fromEntries(corrections.map((f) => [f.fieldKey, f.verifiedValue!]));

  return {
    company, documents, masterVersions, filing, candidates, values, corrections,
    mapping: buildFieldMappingSnapshot({ financialYear, hasCompletedExtraction: candidates.length > 0, candidates, values }),
    validation: runValidationEngine({ companyId: company.id, companyCin: company.cin, financialYear, candidates, values, documents }),
  };
}
