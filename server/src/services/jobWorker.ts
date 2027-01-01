import { check } from "./checks.js";
import { enrich } from "../pipeline/python.js";
import { createHash } from "node:crypto";
import { forFiling, otherFormValues } from "../pipeline/annualExtraction.js";
import {
  getFormMapping,
  isConfidenceUncertain,
  normalizeValue,
  validateFormPayload,
} from "@mca-autopilot/schemas";
import { Prisma } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { extractDocumentCandidates } from "../pipeline/documentExtractor.js";
import { classifyDocumentContent } from "../pipeline/documentClassifier.js";
import { processDocumentContent } from "../pipeline/ocrService.js";
import { recordAuditEvent } from "./auditService.js";
import { LocalDocumentStorage, runMalwareScanCheck } from "./storageService.js";

const storage = new LocalDocumentStorage();

export async function runDocumentPipelineJob(jobId: string): Promise<void> {
  const job = await prisma.processingJob.findUnique({ where: { id: jobId } });
  if (!job || !job.documentId) {
    return;
  }

  const document = await prisma.document.findUnique({
    where: { id: job.documentId },
    include: { company: { select: { cin: true, name: true } } },
  });
  if (!document) {
    return;
  }

  try {
    await prisma.processingJob.update({
      where: { id: job.id },
      data: {
        status: "running",
        currentStage: "scanning",
        attemptCount: { increment: 1 },
        startedAt: new Date(),
      },
    });
    await prisma.document.update({
      where: { id: document.id },
      data: { processingStatus: "scanning" },
    });

    const buffer = await storage.read(document.storageKey);
    if (
      createHash("sha256").update(buffer).digest("hex") !==
      document.sha256Checksum
    )
      throw Error("Document checksum mismatch.");
    const scanResult = await runMalwareScanCheck(buffer);
    await prisma.document.update({
      where: { id: document.id },
      data: {
        scanStatus: scanResult.status,
        scanDetails: scanResult.details,
        processingStatus: "processing",
      },
    });
    await prisma.processingJob.update({
      where: { id: job.id },
      data: { currentStage: "processing" },
    });

    if (scanResult.status !== "clean")
      throw Error("File quarantined. A successful malware check is required.");
    const fileType =
      document.fileType as import("./storageService.js").AllowedFileType;
    const ocrResult = await processDocumentContent(buffer, fileType);

    const contentClassification = classifyDocumentContent({
      fileType,
      text: ocrResult.pages.map((p) => p.text).join("\n"),
      usedOcr: ocrResult.pages.some((p) => p.method === "tesseract_ocr"),
      pages: ocrResult.pages.map((p) => ({
        pageNumber: p.pageNumber,
        text: p.text,
        method: p.method,
      })),
    });

    await prisma.document.update({
      where: { id: document.id },
      data: {
        pageCount: ocrResult.pageCount,
        processingStatus: "ocr_completed",
        docType:
          document.docType === "unclassified"
            ? contentClassification.primaryType
            : document.docType,
        classificationConfidence: contentClassification.confidence,
        ocrMetadata: {
          engine: ocrResult.engine,
          pageCount: ocrResult.pageCount,
          classification: { ...contentClassification } as unknown as Prisma.InputJsonObject,
          pages: ocrResult.pages.map((p) => ({
            pageNumber: p.pageNumber,
            text: p.text,
            method: p.method,
          })),
        },
      },
    });
    await prisma.processingJob.update({
      where: { id: job.id },
      data: { currentStage: "ocr_completed" },
    });

    const target = (job.payload ?? {}) as {
      formType?: string;
      formVersion?: string;
      financialYear?: string;
    };
    const heading = ocrResult.pages[0]?.text.slice(0, 1200) ?? "";
    const detected = heading
      .match(/\bForm\s+(?:No\.?\s*)?(AOC[- ]4|MGT[- ]7A?|DIR[- ]12)\b/i)?.[1]
      .toUpperCase()
      .replace(" ", "-");
    const mapping = getFormMapping(
      target.formType ?? "AOC-4",
      target.formVersion,
    );
    if (detected && detected !== mapping.formType)
      throw new Error("Document type conflicts with selected filing.");
    const { formType, formVersion } = mapping;
    if (mapping.financialYearRequired) {
      const start = heading.length
        ? ocrResult.pages[0]?.text.match(
            /\bFrom\s*\(DD\/MM\/YYYY\)\s*01\/04\/(\d{4})/i,
          )?.[1]
        : undefined;
      const end = ocrResult.pages[0]?.text.match(
        /\bTo\s*\(DD\/MM\/YYYY\)\s*31\/03\/(\d{4})/i,
      )?.[1];
      const inferred =
        start && end && Number(end) === Number(start) + 1
          ? start + "-" + end.slice(-2)
          : undefined;
      if (inferred && target.financialYear && inferred !== target.financialYear)
        throw new Error("Document financial year differs from selected year.");
      target.financialYear = inferred ?? target.financialYear;
      if (!target.financialYear)
        throw new Error(
          "Financial year could not be detected. Select the year and upload again.",
        );
    } else target.financialYear = "";
    await prisma.processingJob.update({
      where: { id: job.id },
      data: {
        payload: {
          formType,
          formVersion,
          financialYear: target.financialYear ?? "",
        },
      },
    });
    const raw = extractDocumentCandidates(ocrResult.pages);
    const syntheticSet = new Set(
      (process.env.SYNTHETIC_SHA256 ?? "")
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    );
    const isVerifiedSynthetic = syntheticSet.has(
      document.sha256Checksum.toLowerCase(),
    );
    const enriched =
      formType === "AOC-4" && fileType !== "csv"
        ? await enrich(
            raw,
            ocrResult.pages,
            fileType,
            buffer,
            target.financialYear!,
            {
              dataClassification: isVerifiedSynthetic ? "synthetic" : "confidential",
              externalAiAuthorized: false,
            },
          )
        : null;
    const summary = formType === "AOC-4"
      ? { ...enriched, supplemental: [...(enriched?.supplemental ?? []), ...otherFormValues(raw, mapping, target.financialYear!)] }
      : enriched;
    if (
      raw.candidates.some(
        (c) =>
          c.fieldKey === "cin" &&
          c.extractedValue !== document.company.cin.toUpperCase(),
      )
    )
      throw new Error(
        "Document CIN differs from selected company. Choose the matching company before uploading.",
      );
    const extraction = forFiling(
      raw,
      mapping,
      target?.financialYear,
      document.company.cin,
    );
    const cover = ocrResult.pages[0]?.text ?? "";
    const signedForm = /_SRN_FORM_/i.test(cover) && /AOC[- ]4|Extract of Board.s Report/i.test(cover);
    const reference = formType==="AOC-4" && (document.docType==="signed_reference" ||
      (signedForm && document.docType!=="previous_roc_filing"));
    const comparison = reference ? extraction.candidates : [];
    if (reference) {
      const name = comparison.find(c=>c.fieldKey==="companyName")?.extractedValue;
      const canonical = (s:string) => s.toUpperCase().replace(/[^A-Z0-9]/g,"");
      if (!comparison.some(c=>c.fieldKey==="cin") && (!name || canonical(name)!==canonical(document.company.name)))
        throw new Error("Cannot match reference to company. Check the signed form.");
      const meetingList = comparison.find(c=>c.fieldKey==="boardMeetingDates");
      if (meetingList && target.financialYear) {
        const start = Number(target.financialYear.slice(0,4));
        if (meetingList.extractedValue.split(", ").some(d=>d < start+"-04-01" || d > (start+1)+"-03-31"))
          throw new Error("Check the year of the reference board meetings.");
      }
      extraction.candidates=[];
      extraction.docType="signed_reference";
    }
    await prisma.$transaction(
      async (tx) => {
        // Serialize reconciliation for this company, after the expensive OCR stage.
        await tx.$queryRaw`SELECT id FROM companies WHERE id = ${document.companyId}::uuid FOR UPDATE`;

        if (
          !(await tx.document.findFirst({
            where: { id: document.id, archivedAt: null },
            select: { id: true },
          }))
        ) {
          throw new Error("Document removed during processing.");
        }
        let filing = await tx.filing.findFirst({
          where: {
            companyId: document.companyId,
            formType,
            formVersion,
            ...(target?.financialYear || mapping.financialYearRequired
              ? { financialYear: target?.financialYear ?? "" }
              : {}),
            archivedAt: null,
          },
          orderBy: { createdAt: "desc" },
        });

        if (!filing) {
          filing = await tx.filing.create({
            data: {
              companyId: document.companyId,
              formType,
              formVersion,
              financialYear: target?.financialYear ?? "",
              status: "in_review",
            },
          });
        }

        await tx.filingDocument.upsert({
          where: {
            filingId_documentId_documentRole: {
              filingId: filing.id,
              documentId: document.id,
              documentRole: extraction.docType,
            },
          },
          update: {},
          create: {
            companyId: document.companyId,
            filingId: filing.id,
            documentId: document.id,
            documentRole: extraction.docType,
          },
        });

        if (extraction.candidates.length) {
          await tx.extractionCandidate.createMany({
            data: extraction.candidates.map((cand) => ({
              companyId: document.companyId,
              filingId: filing.id,
              documentId: document.id,
              jobId: job.id,
              fieldKey: cand.fieldKey,
              extractedValue: cand.extractedValue,
              confidenceScore: cand.confidenceScore,
              sourcePage: cand.sourcePage,
              sourceReference: {
                documentId: document.id,
                filename: document.filename,
                page: cand.sourcePage,
                ...cand.evidence,
                snippet: cand.evidenceSnippet,
              },
              candidateStatus: "pending",
            })),
          });
        }

        const definitions = new Map(
          mapping.fields.map((field) => [field.fieldKey, field]),
        );
        for (const { fieldKey, fieldLabel, section } of extraction.candidates) {
          if (!definitions.has(fieldKey))
            definitions.set(fieldKey, {
              fieldKey,
              fieldLabel,
              section,
              inputType: "text",
              required: false,
              selectors: [],
            });
        }
        for (const fieldDef of definitions.values()) {
          if (fieldDef.manualOnly) continue;

          const allCandidates = await tx.extractionCandidate.findMany({
            where: {
              filingId: filing.id,
              fieldKey: fieldDef.fieldKey,
              OR: [{ documentId: null }, { document: { archivedAt: null } }],
              candidateStatus: { in: ["pending", "selected"] },
            },
            orderBy: { createdAt: "desc" },
          });

          const existingField = await tx.filingField.findUnique({
            where: {
              filingId_fieldKey: {
                filingId: filing.id,
                fieldKey: fieldDef.fieldKey,
              },
            },
          });

          // Retain the verified value for audit. Reopen a discrepancy for CA review.
          if (
            existingField &&
            ["approved", "edited"].includes(existingField.reviewStatus)
          ) {
            const verified = normalizeValue(
              existingField.verifiedValue ?? "",
              fieldDef.normalization,
            );
            const disagreements = allCandidates.filter(
              (c) =>
                c.jobId === job.id &&
                normalizeValue(
                  c.extractedValue ?? "",
                  fieldDef.normalization,
                ) !== verified,
            );
            if (disagreements.length) {
              await tx.filingField.update({
                where: { id: existingField.id },
                data: {
                  reviewStatus: "pending",
                  validationStatus: "conflict",
                  validationMessage:
                    "New evidence differs from the previously verified value. Review both.",
                  conflictSummary: disagreements.map((c) => ({
                    candidateId: c.id,
                    documentId: c.documentId,
                    sourcePage: c.sourcePage,
                    extractedValue: c.extractedValue,
                    confidenceScore: c.confidenceScore,
                  })),
                },
              });
            }
            continue;
          }
          if (existingField && !allCandidates.some((c) => c.jobId === job.id))
            continue;

          const distinctValues = new Set(
            allCandidates
              .map((c) => c.extractedValue)
              .filter((v): v is string => Boolean(v))
              .map((v) =>
                fieldDef.normalization
                  ? normalizeValue(v, fieldDef.normalization)
                  : v.trim(),
              ),
          );

          let validationStatus = "missing";
          let validationMessage: string | null = "No candidate extracted yet.";
          let selectedCandidateId: string | null = null;
          let conflictSummary: unknown = null;

          if (allCandidates.length > 0) {
            const latest = allCandidates[0];
            if (distinctValues.size > 1) {
              validationStatus = "conflict";
              validationMessage = fieldDef.fieldKey==="directorDin" ? "Multiple directors found. Check the authorising resolution and select the filing signatory." : `Conflicting values extracted across ${distinctValues.size} candidates.`;
              conflictSummary = allCandidates.map((c) => ({
                candidateId: c.id,
                documentId: c.documentId,
                sourcePage: c.sourcePage,
                extractedValue: c.extractedValue,
                confidenceScore: c.confidenceScore,
              }));
            } else {
              selectedCandidateId = latest.id;
              const uncertain = isConfidenceUncertain(
                mapping,
                fieldDef.fieldKey,
                latest.confidenceScore,
              );
              const formatCheck = validateFormPayload(
                formType,
                {
                  [fieldDef.fieldKey]: latest.extractedValue,
                },
                formVersion,
                true,
              );
              const formatIssue = formatCheck.issues.find(
                (i) => i.fieldKey === fieldDef.fieldKey,
              );

              if (formatIssue) {
                validationStatus = formatIssue.status;
                validationMessage = formatIssue.message;
              } else if (uncertain) {
                validationStatus = "uncertain";
                validationMessage =
                  "Confidence below field threshold; manual review required.";
              } else {
                validationStatus = "valid";
                validationMessage = "Awaiting CA verification.";
              }
            }
          }

          await tx.filingField.upsert({
            where: {
              filingId_fieldKey: {
                filingId: filing.id,
                fieldKey: fieldDef.fieldKey,
              },
            },
            update: {
              selectedCandidateId,
              validationStatus,
              validationMessage,
              conflictSummary: conflictSummary ?? undefined,
              reviewStatus: "pending",
            },
            create: {
              companyId: document.companyId,
              filingId: filing.id,
              fieldKey: fieldDef.fieldKey,
              fieldLabel: fieldDef.fieldLabel,
              section: fieldDef.section,
              dataType: fieldDef.inputType,
              selectedCandidateId,
              validationStatus,
              validationMessage,
              conflictSummary: conflictSummary ?? undefined,
              reviewStatus: "pending",
            },
          });
        }

        await tx.document.update({
          where: { id: document.id },
          data: {
            docType: extraction.docType,
            classificationConfidence: extraction.classificationConfidence,
            processingStatus: "awaiting_review",
          },
        });

        await tx.processingJob.update({
          where: { id: job.id },
          data: {
            status: "completed",
            filingId: filing.id,
            currentStage: "extraction_completed",
            completedAt: new Date(),
            resultSummary: {
              filingId: filing.id,
              docType: extraction.docType,
              candidateCount: extraction.candidates.length,
              mapping: reference ? {...summary, comparison: comparison.map(({fieldKey, extractedValue, sourcePage, evidenceSnippet})=>({fieldKey, extractedValue, sourcePage, evidenceSnippet}))} : summary,
              formType,
              financialYear: target.financialYear ?? "",
            },
          },
        });

        await check(
          tx,
          filing.id,
          "extraction",
          document.uploadedById ?? undefined,
        );
        await recordAuditEvent(
          {
            action: "document.extracted",
            resourceType: "document",
            resourceId: document.id,
            details: {
              jobId: job.id,
              filingId: filing.id,
              candidateCount: extraction.candidates.length,
            },
          },
          tx,
        );
      },
      { timeout: 30000 },
    );
  } catch (err) {
    console.error("Document job failed:", job.id, err);
    // Shown to the user, so never a database or disk message.
    const message = err instanceof Error && err.constructor === Error && !("code" in err)
      ? err.message : "Document processing failed. Try again.";
    await prisma.document.update({
      where: { id: document.id },
      data: { processingStatus: "failed" },
    });
    await prisma.processingJob.update({
      where: { id: job.id },
      data: {
        status: "failed",
        errorMessage: message,
        completedAt: new Date(),
      },
    });
    await recordAuditEvent({
      action: "document.extraction_failed",
      resourceType: "document",
      resourceId: document.id,
      details: { jobId: job.id, error: message },
    });
  }
}

// One file at a time: each virus scan loads about 1 GB of definitions.
let queue = Promise.resolve();
export function enqueueDocumentPipelineJob(jobId: string): void {
  queue = queue
    .then(() => runDocumentPipelineJob(jobId))
    .catch((err) => console.error("Document job failed:", jobId, err));
}

/** Call once at startup. Jobs live in this process, so a stop leaves them queued or running. */
export async function resumeInterruptedJobs(where: Prisma.ProcessingJobWhereInput = {}): Promise<void> {
  const jobs = await prisma.processingJob.findMany({
    where: { ...where, documentId: { not: null }, status: { in: ["queued", "running"] } },
    orderBy: { createdAt: "asc" },
  });
  for (const job of jobs) {
    if (job.attemptCount < job.maxAttempts) {
      enqueueDocumentPipelineJob(job.id);
      continue;
    }
    // A file that stops the server every time must not be retried forever.
    await prisma.processingJob.update({
      where: { id: job.id },
      data: { status: "failed", errorMessage: "Processing stopped three times. Check the file.", completedAt: new Date() },
    });
    await prisma.document.update({ where: { id: job.documentId! }, data: { processingStatus: "failed" } });
  }
}
