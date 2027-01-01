import {recheck} from "../services/checks.js";
import {companyAccess} from "../middleware/access.js";
import { archiveDocument } from "../services/archiveDocument.js";
import { getFormMapping, isFinancialYear } from "@mca-autopilot/schemas";
import { createHash,randomUUID } from "node:crypto";
import { Router } from "express";
import multer from "multer";
import { prisma } from "../db/prisma.js";
import { requireAuth, requireRoles } from "../middleware/auth.js";
import { refused, serverError } from "../middleware/errors.js";
import { ArchivedResourceError, assertCompanyNotArchived } from "../services/archivalGuard.js";
import { recordAuditEvent } from "../services/auditService.js";
import { enqueueDocumentPipelineJob } from "../services/jobWorker.js";
import { financialYearRow } from "../services/financialYear.js";
import { identifyFiling } from "../pipeline/aocPreview.js";
import { LocalDocumentStorage, runMalwareScanCheck, detectAllowedFileType } from "../services/storageService.js";

const maxBytes = Number(process.env.MAX_UPLOAD_SIZE_MB ?? 25) * 1024 * 1024;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxBytes },
  // Browsers send names as UTF-8; the default would garble anything but English.
  defParamCharset: "utf8",
});
const storage = new LocalDocumentStorage();

export function createDocumentsRouter(): Router {
  const router = Router();

  router.post("/aoc4/identify", requireAuth, requireRoles("ca_partner"), upload.single("file"), async(req,res)=>{
    try {
      if(!req.file || detectAllowedFileType(req.file.buffer,req.file.originalname)?.fileType!=="pdf"){
        res.status(400).json({error:"Select an AOC-4 PDF."}); return;
      }
      if((await runMalwareScanCheck(req.file.buffer)).status!=="clean"){
        res.status(423).json({error:"Security scan did not clear this PDF. Check ClamAV and its signatures."});return;
      }
      res.json(await identifyFiling(req.file.buffer));
    } catch { res.status(422).json({error:"Could not identify a single AOC-4. Check the form, CIN and reporting year or add the company manually."}); }
  });
  router.get(
    "/companies/:companyId/documents",
    requireAuth,
    requireRoles("admin", "ca_partner", "ca_associate", "reviewer"),
    companyAccess,
    async (req, res) => {
      try {
        const companyId = String(req.params.companyId);
        const yearLabel=String(req.query.financialYear??"");
        if(yearLabel&&!isFinancialYear(yearLabel)){res.status(400).json({error:"Select a valid year."});return;}
        const docs = await prisma.document.findMany({
          where: { companyId, archivedAt: null,...(yearLabel?{yearLabel}:{}) },
          orderBy: { uploadedAt: "desc" },
          select: {
            id: true,
            companyId: true,
            yearLabel:true,filename: true,
            mimeType: true,
            fileType: true,
            docType: true,
            classificationConfidence: true,
            sha256Checksum: true,
            fileSizeBytes: true,
            pageCount: true,
            scanStatus: true,
            scanDetails: true,
            processingStatus: true,
            ocrMetadata: true,
            uploadedAt: true,
            uploadedBy: { select: { fullName: true } },
            jobs: {
              where: { companyId },
              orderBy: { createdAt: "desc" },
              take: 1,
              select: { status: true, errorMessage: true, resultSummary: true },
            },
          },
        });

        res.json({
          documents: docs.map(({jobs,...d}) => {
            const result=jobs[0]?.resultSummary as {mapping?:{
              comparison?: Array<{fieldKey:string,extractedValue:string,sourcePage:number}>,
              supplemental?: Array<{field:string,label:string,value:string,location:string,unit?:string,inventoryId?:number,warning?:string,formula?:string}>
            }} | null;
            const evidence=d.scanStatus==="clean" ? result?.mapping : null;
            const meta = (d.ocrMetadata && typeof d.ocrMetadata === "object" ? d.ocrMetadata : null) as {
              classification?: { labels?: string[]; detectedFormat?: string; requiresManualConfirmation?: boolean };
            } | null;
            const { ocrMetadata: _omitMeta, ...safeDoc } = d;
            return {
              ...safeDoc,
              fileSizeBytes:Number(d.fileSizeBytes),
              errorMessage: jobs[0]?.status === "failed" ? (jobs[0]?.errorMessage ?? "Extraction failed.") : null,
              detectedLabels: meta?.classification?.labels ?? (d.docType && d.docType !== "unclassified" ? [d.docType] : []),
              detectedFormat: meta?.classification?.detectedFormat ?? d.fileType,
              requiresManualConfirmation: meta?.classification?.requiresManualConfirmation ?? d.docType === "unclassified",
              supportingEvidence:[
              ...(evidence?.comparison??[]).map(r=>({key:r.fieldKey,value:r.extractedValue,source:"Page "+r.sourcePage})),
              ...(evidence?.supplemental??[]).map(r=>({key:r.inventoryId ? "#"+r.inventoryId+" · "+r.label : r.field,value:r.value+(r.unit?" "+r.unit:""),source:[r.location,r.inventoryId ? null : r.label,r.warning,r.formula].filter(Boolean).join(" · ")})),
            ]};
          }),
        });
      } catch (err) {
        serverError(res, err, "Failed to list documents.");
      }
    },
  );

  router.post(
    "/companies/:companyId/documents/:documentId/extract",
    requireAuth,
    requireRoles("admin", "ca_partner", "ca_associate"),
    companyAccess,
    async (req, res) => {
      try {
        const companyId = String(req.params.companyId);
        const documentId = String(req.params.documentId);
        const doc = await prisma.document.findFirst({
          where: { id: documentId, companyId, archivedAt: null },
          select: { id: true, yearLabel: true },
        });
        if (!doc) {
          res.status(404).json({ error: "Active document not found." });
          return;
        }
        const job = await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM companies WHERE id=${companyId}::uuid FOR UPDATE`;
          if (await tx.processingJob.count({ where: { documentId: doc.id, status: { in: ["queued", "running"] } } })) return null;
          await tx.document.update({ where: { id: doc.id }, data: { processingStatus: "queued" } });
          return tx.processingJob.create({ data: {
            companyId,
            documentId: doc.id,
            jobType: "ocr_extraction",
            status: "queued",
            currentStage: "queued",
            idempotencyKey: `retry:${doc.id}:${Date.now()}`,
            payload: {
              formType: "AOC-4",
              formVersion: getFormMapping("AOC-4").formVersion,
              financialYear: doc.yearLabel ?? "",
            },
          } });
        });
        if (!job) {
          res.status(409).json({ error: "This document is already being read." });
          return;
        }
        enqueueDocumentPipelineJob(job.id);
        res.status(202).json({ jobId: job.id, status: "queued" });
      } catch (err) {
        serverError(res, err, "Failed to start extraction.");
      }
    },
  );

  router.delete(
    "/companies/:companyId/documents/:documentId",
    requireAuth,
    requireRoles("admin", "ca_partner", "ca_associate"),
    companyAccess,
    async (req,res) => {
      try {
        const removed = await archiveDocument(String(req.params.companyId), String(req.params.documentId), req.user!.sub);
        if (!removed) { res.status(404).json({error:"Active document not found."}); return; }
        res.sendStatus(204);
      } catch {
        res.status(500).json({error:"Could not remove this document. Please retry."});
      }
    },
  );

  router.post(
    "/companies/:companyId/documents",
    requireAuth,
    requireRoles("admin", "ca_partner", "ca_associate"),
    companyAccess,
    upload.single("file"),
    async (req, res) => {
      try {
        const companyId = String(req.params.companyId);
        const company = await prisma.company.findUnique({
          where: { id: companyId },
          select: { id: true, archivedAt: true },
        });
        if (!company) {
          res.status(404).json({ error: `Company ${companyId} not found.` });
          return;
        }
        assertCompanyNotArchived(company);

        if (!req.file) {
          res.status(400).json({ error: "No file uploaded (expected multipart field 'file')." });
          return;
        }

        const {formType,formVersion,financialYearRequired} = getFormMapping(String(req.body?.formType ?? "AOC-4"), req.body?.formVersion);
        if(process.env.NODE_ENV!=="test" && (formType!=="AOC-4" || formVersion!==getFormMapping("AOC-4").formVersion)){res.status(400).json({error:"Only AOC-4 is open for new uploads."});return;}
        const financialYear = String(req.body?.financialYear ?? "").trim();
        if ((financialYearRequired || financialYear) && (!isFinancialYear(financialYear)||Number(financialYear.slice(0,4))<1900)) {
          res.status(400).json({error:"Choose a financial year such as 2025-26."});
          return;
        }
        const candidateChecksum = createHash("sha256").update(req.file.buffer).digest("hex");
        const existingDuplicate = await prisma.document.findFirst({
          where: {
            companyId,
            yearLabel: financialYear || null,
            sha256Checksum: candidateChecksum,
            archivedAt: null,
          },
          select: {
            id: true,
            filename: true,
            docType: true,
            processingStatus: true,
            uploadedAt: true,
          },
        });
        if (existingDuplicate) {
          res.status(409).json({
            error: `Duplicate document detected: "${existingDuplicate.filename}" with the same SHA-256 checksum is already uploaded for FY ${financialYear || "unspecified"}.`,
            duplicateDocument: existingDuplicate,
          });
          return;
        }

        const stored = await storage.save(companyId, req.file.originalname, req.file.buffer, financialYear);
        const docType = String(req.body?.docType ?? "unclassified");

        const result = await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM companies WHERE id=${companyId}::uuid FOR UPDATE`;
          await tx.company.findFirstOrThrow({where:{id:companyId,archivedAt:null}});
          if (financialYearRequired) {
            await tx.financialYear.createMany({ skipDuplicates: true, data: financialYearRow(companyId, financialYear) });
          }
          const doc = await tx.document.create({
            data: {
              companyId,
              yearLabel:financialYear||null,
              uploadedById: req.user?.sub ?? null,
              filename: req.file!.originalname,
              mimeType: stored.mimeType,
              fileType: stored.fileType,
              docType,
              storageKey: stored.storageKey,
              sha256Checksum: stored.sha256Checksum,
              fileSizeBytes: BigInt(stored.fileSizeBytes),
              scanStatus: "pending",
              processingStatus: "queued",
            },
          });

          const job = await tx.processingJob.create({
            data: {
              idempotencyKey: `doc-pipeline:${doc.id}:${randomUUID()}`,
              companyId,
              documentId: doc.id,
              jobType: "document_pipeline",
              payload: {formType,formVersion,financialYear},
              status: "queued",
              currentStage: "queued",
            },
          });

          await recordAuditEvent(
            {
              actorUserId: req.user?.sub ?? null,
              actorEmail: req.user?.email ?? null,
              action: "document.uploaded",
              resourceType: "document",
              resourceId: doc.id,
              ipAddress: req.ip,
              details: {
                companyId,
                filename: doc.filename,
                sha256Checksum: doc.sha256Checksum,
                jobId: job.id,
              },
            },
            tx,
          );

          if(financialYearRequired)await recheck(tx,companyId,"document.upload",req.user!.sub,financialYear);
          return { doc, job };
        });

        enqueueDocumentPipelineJob(result.job.id);

        res.status(202).json({
          document: {
            ...result.doc,
            fileSizeBytes: Number(result.doc.fileSizeBytes),
          },
          jobId: result.job.id,
        });
      } catch (err) {
        if (err instanceof ArchivedResourceError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        refused(res, err, "Failed to upload document.");
      }
    },
  );

  router.get("/companies/:companyId/documents/:documentId/pages",requireAuth,companyAccess,async(req,res)=>{
    try{
      const doc=await prisma.document.findFirst({where:{id:String(req.params.documentId),companyId:String(req.params.companyId),archivedAt:null,scanStatus:"clean"},select:{ocrMetadata:true}});
      if(!doc){res.status(404).json({error:"Document not found for this company."});return;}
      res.json(doc.ocrMetadata);
    }catch(err){serverError(res,err,"Failed to load the document text.");}
  });

  router.get(
    "/companies/:companyId/documents/:documentId/file",
    requireAuth,
    requireRoles("admin", "ca_partner", "ca_associate", "reviewer"),
    companyAccess,
    async (req, res) => {
      try {
        const companyId = String(req.params.companyId);
        const documentId = String(req.params.documentId);
        const doc = await prisma.document.findFirst({
          where: { id: documentId, companyId, archivedAt: null },
        });
        if (!doc) {
          res.status(404).json({ error: "Document not found for this company." });
          return;
        }

        if(doc.scanStatus!=="clean"){res.status(423).json({error:"Document awaiting security clearance."});return;}
        const buffer = await storage.read(doc.storageKey);
        if(createHash("sha256").update(buffer).digest("hex")!==doc.sha256Checksum){res.sendStatus(409);return;}
        res.setHeader("Content-Type", doc.mimeType);
        res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(doc.filename)}"`);
        res.send(buffer);
      } catch (err) {
        serverError(res, err, "Failed to stream document.");
      }
    },
  );

  router.get(
    "/jobs/:jobId",
    requireAuth,
    requireRoles("admin", "ca_partner", "ca_associate", "reviewer"),
    companyAccess,
    async (req, res) => {
      try {
        res.json({ job: await prisma.processingJob.findUniqueOrThrow({ where: { id: String(req.params.jobId) } }) });
      } catch (err) {
        serverError(res, err, "Failed to load the reading progress.");
      }
    },
  );

  return router;
}
