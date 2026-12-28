import {recheck} from "../services/checks.js";
import { Prisma } from "@prisma/client";
import { getFormMapping, normalizeValue } from "@mca-autopilot/schemas";
import { prisma } from "../db/prisma.js";
import { recordAuditEvent } from "./auditService.js";

export async function archiveDocument(companyId: string, documentId: string, actorUserId: string) {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM companies WHERE id = ${companyId}::uuid FOR UPDATE`;
    const result = await tx.document.updateMany({
      where: { id: documentId, companyId, archivedAt: null, company: { archivedAt: null } },
      data: { archivedAt: new Date(), archivedById: actorUserId },
    });
    if (!result.count) return false;

    const doc=await tx.document.findUniqueOrThrow({where:{id:documentId}});
    const affected = await tx.extractionCandidate.findMany({
      where: { companyId, documentId },
      distinct: ["filingId", "fieldKey"],
      select: { filingId: true, fieldKey: true },
    });
    for (const {filingId, fieldKey} of affected) {
      const field = await tx.filingField.findUnique({
        where: { filingId_fieldKey: { filingId, fieldKey } },
        include: { selectedCandidate: true, filing: true },
      });
      if (!field || field.filing.archivedAt || field.reviewStatus === "rejected") continue;
      if (field.reviewStatus !== "pending" && field.selectedCandidate?.documentId !== documentId) continue;
      const remaining = await tx.extractionCandidate.findMany({
        where: { filingId, fieldKey, candidateStatus: { in: ["pending","selected"] },
          OR: [{documentId:null},{document:{archivedAt:null}}] },
        orderBy: { createdAt: "desc" },
        select: { id:true, documentId:true, sourcePage:true, extractedValue:true, confidenceScore:true },
      });
      const mapping = getFormMapping(field.filing.formType, field.filing.formVersion);
      const rules = mapping.fields.find(f=>f.fieldKey===fieldKey)?.normalization;
      const conflict = new Set(remaining.map(c=>normalizeValue(c.extractedValue ?? "", rules))).size > 1;
      await tx.filingField.update({
        where: {id:field.id},
        data: {
          selectedCandidateId: conflict ? null : remaining[0]?.id ?? null,
          verifiedValue:null, reviewedAt:null, reviewedById:null, reviewStatus:"pending",
          validationStatus: conflict ? "conflict" : remaining.length ? "uncertain" : "missing",
          validationMessage: remaining.length ? "Review the remaining evidence." : "No active source remains.",
          conflictSummary: conflict ? remaining.map(({id,...c})=>({candidateId:id,...c})) : Prisma.DbNull,
        },
      });
    }
    const masterSource=await tx.masterVersion.count({where:{companyId,documentId,status:"verified"}});
    if(doc.yearLabel||masterSource)await recheck(tx,companyId,"document.archive",actorUserId,masterSource?undefined:doc.yearLabel!);
    await recordAuditEvent({ actorUserId, action:"document.archived", resourceType:"document",
      resourceId:documentId, details:{companyId} },tx);
    return true;
  }, {timeout:30000});
}
